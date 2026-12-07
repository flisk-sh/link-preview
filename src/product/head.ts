// Reads the preview fields from the head of an HTML page. One pass of one regular expression: a Worker on the free
// plan has 10 ms of CPU. Comments, scripts and styles are skipped, and reading ends where the head does.

export interface Head {
	title?: string;
	/** meta name/property (lower case) to its first non-empty content. */
	meta: Record<string, string>;
	canonical?: string;
	icon?: string;
	base?: string;
	/** Characters before the first og: tag; some crawlers stop reading early. */
	ogAt?: number;
	/** Set when a limit below ended the reading before the head did. */
	capped?: boolean;
}

const TOKEN =
	/<!--[\s\S]*?(?:-->|$)|<(script|style|noscript|template)\b[^<>]*>[\s\S]*?(?:<\/\1\s*>|$)|<(meta|link|base)\b((?:"[^"]{0,8000}"|'[^']{0,8000}'|[^<>"'])*)>|<title\b[^<>]*>([^<]*)|(<\/head\s*>|<body[\s>])/gi;
const ATTRIBUTE =
	/([^\s"'=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
	ndash: "\u2013",
	mdash: "\u2014",
	hellip: "\u2026",
	rsquo: "\u2019",
	middot: "\u00b7",
	lsquo: "\u2018",
	ldquo: "\u201c",
	rdquo: "\u201d",
	bull: "\u2022",
	trade: "\u2122",
	euro: "\u20ac",
};

// The names of U+00A1 to U+00FF in order, so accented titles are not copied into tags as "&eacute;". Case matters.
const LATIN1 = new Map(
	"iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml"
		.split(" ")
		.map((name, i) => [name, String.fromCharCode(161 + i)]),
);

export function unescapeHtml(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (all, name: string) => {
		if (name[0] !== "#")
			return LATIN1.get(name) ?? ENTITIES[name.toLowerCase()] ?? all;
		const code =
			name[1] === "x" || name[1] === "X"
				? Number.parseInt(name.slice(2), 16)
				: Number(name.slice(1));
		return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
	});
}

function attributes(text: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const m of text.matchAll(ATTRIBUTE))
		out[m[1].toLowerCase()] ??= unescapeHtml(m[2] ?? m[3] ?? m[4] ?? "").trim();
	return out;
}

// Real heads stay far below these. Without them a megabyte of tiny tags costs several times the CPU a Worker has.
const MAX_TAGS = 1500;
const MAX_ATTRIBUTE_CHARS = 200_000;

export function parseHead(html: string): Head {
	const head: Head = { meta: Object.create(null) };
	let tags = 0;
	let chars = 0;
	for (const m of html.matchAll(TOKEN)) {
		if (m[5]) break;
		if (m[4] !== undefined) {
			head.title ??= unescapeHtml(m[4]).replace(/\s+/g, " ").trim() || undefined;
			continue;
		}
		const tag = m[2]?.toLowerCase();
		if (!tag) continue;
		// Capped: a megabyte of attributes in one tag would cost more CPU than a Worker has.
		chars += Math.min(m[3].length, 16_000);
		if (++tags > MAX_TAGS || chars > MAX_ATTRIBUTE_CHARS) {
			head.capped = true;
			break;
		}
		const a = attributes(m[3].slice(0, 16_000));
		if (tag === "meta") {
			const key = (a.property || a.name)?.toLowerCase();
			if (!key || !a.content) continue;
			head.meta[key] ??= a.content;
			if (key.startsWith("og:")) head.ogAt ??= m.index;
		} else if (tag === "base") {
			head.base ??= a.href || undefined;
		} else if (a.href) {
			const rel = a.rel?.toLowerCase().split(/\s+/) ?? [];
			if (rel.includes("canonical")) head.canonical ??= a.href;
			if (rel.includes("apple-touch-icon")) head.icon = a.href;
			else if (rel.includes("icon")) head.icon ??= a.href;
		}
	}
	return head;
}

// A comment stops at the next </head, and their number is bounded: otherwise repeated openings are rescanned each time.
const END = /<\/head\s*>\s*(?:<!--(?:(?!-->|<\/head)[\s\S]){0,500}-->\s*){0,5}<body[\s>]/i;

/** A `until` for the page fetch: true once the head has closed and the body begins. */
export function headEnd(): (chunk: Uint8Array) => boolean {
	const decoder = new TextDecoder("latin1");
	let tail = "";
	return (chunk) => {
		const text = tail + decoder.decode(chunk);
		tail = text.slice(-600);
		return END.test(text);
	};
}

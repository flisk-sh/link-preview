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
};

export function unescapeHtml(text: string): string {
	return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name: string) => {
		if (name[0] !== "#") return ENTITIES[name.toLowerCase()] ?? all;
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

export function parseHead(html: string): Head {
	const head: Head = { meta: Object.create(null) };
	for (const m of html.matchAll(TOKEN)) {
		if (m[5]) break;
		if (m[4] !== undefined) {
			head.title ??= unescapeHtml(m[4]).replace(/\s+/g, " ").trim() || undefined;
			continue;
		}
		const tag = m[2]?.toLowerCase();
		if (!tag) continue;
		const a = attributes(m[3]);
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

const END = /<\/head\s*>\s*(?:<!--[\s\S]{0,500}?-->\s*)*<body[\s>]/i;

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

// One public post from X or Bluesky, as facts and as a card (docs/adr/0001). Both networks answer oEmbed without a key, and
// both put the text in the first <p> and the date in the last link of the HTML they return. Only that is read: their HTML
// and scripts never reach a visitor.
import type { Fetcher } from "../core/net";
import { SITE } from "./site";

export interface Post {
	url: string;
	network: "x" | "bluesky";
	author: string;
	handle: string;
	authorUrl: string;
	text: string;
	/** YYYY-MM-DD, when the network gave a date that can be read. */
	date?: string;
}

/** `missing` is an answer (deleted, private, never there) and is cached; a network that does not answer throws. */
export type PostAnswer = Post | { missing: string };

const NETWORKS = {
	x: { name: "X", oembed: "https://publish.x.com/oembed?omit_script=1&dnt=true&url=", profile: "https://x.com/" },
	bluesky: { name: "Bluesky", oembed: "https://embed.bsky.app/oembed?url=", profile: "https://bsky.app/profile/" },
};

/** The one address of a post, without tracking parameters, or undefined when it is not a post on X or Bluesky. */
export function postTarget(input: unknown): string | undefined {
	if (typeof input !== "string" || input.length > 500) return undefined;
	let url: URL;
	try {
		url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
	} catch {
		return undefined;
	}
	const host = url.hostname.replace(/^(www|mobile)\./, "");
	if (host === "x.com" || host === "twitter.com") {
		const m = /^\/(\w{1,15})\/status\/(\d{1,20})(?:\/|$)/.exec(url.pathname);
		return m ? `https://x.com/${m[1]}/status/${m[2]}` : undefined;
	}
	if (host === "bsky.app") {
		const m = /^\/profile\/([a-zA-Z0-9.:-]{3,253})\/post\/([a-z0-9]{1,20})\/?$/.exec(url.pathname);
		return m ? `https://bsky.app/profile/${m[1]}/post/${m[2]}` : undefined;
	}
	return undefined;
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—" };

/** The text of a piece of HTML: <br> is a line break, other tags go, entities are read once. */
function plain(html: string): string {
	return html
		.replace(/<br\s*\/?>/gi, "\n")
		.split("<").map((part, i) => (!i ? part : /^[\s\d=-]/.test(part) ? "<" + part : part.slice(part.indexOf(">") + 1))).join("")
		.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{2,6}));/gi, (all, dec, hex, name) => {
			if (name) return NAMED[name.toLowerCase()] ?? all;
			const code = dec ? Number(dec) : Number.parseInt(hex, 16);
			return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
		})
		// No control, invisible or direction-changing characters. Line breaks and the joiner inside emoji stay.
		.replace(/(?![\n\u200d])[\p{Cc}\p{Cf}]/gu, "")
		.trim();
}

const string = (v: unknown, max: number) => (typeof v === "string" ? plain(v.replace(/&/g, "&amp;").replace(/</g, "&lt;")).slice(0, max) : "");

/** X writes "September 5, 2025", Bluesky an ISO time. */
function day(text: string): string | undefined {
	const iso = /^\d{4}-\d{2}-\d{2}(?=T|$)/.exec(text);
	if (iso) return iso[0];
	const m = /\b([A-Z][a-z]{2})[a-z]*\.? (\d{1,2}), (\d{4})\b/.exec(text);
	const month = m ? "JanFebMarAprMayJunJulAugSepOctNovDec".indexOf(m[1]) / 3 : -1;
	return m && Number.isInteger(month) && month >= 0
		? `${m[3]}-${String(month + 1).padStart(2, "0")}-${m[2].padStart(2, "0")}`
		: undefined;
}

export async function readPost(url: string, fetcher: Fetcher): Promise<PostAnswer> {
	const network = url.startsWith("https://x.com/") ? "x" : "bluesky";
	const { name, oembed, profile } = NETWORKS[network];
	const res = await fetcher(oembed + encodeURIComponent(url), {
		userAgent: SITE.userAgent,
		accept: "application/json",
		maxBytes: 64 * 1024,
		maxRedirects: 2,
		timeoutMs: 6000,
	});
	if (!res.error && [400, 401, 403, 404, 410].includes(res.status))
		return { missing: `${name} does not show this post: it is deleted, private or was never there.` };
	if (res.error || res.status !== 200) throw new Error(`${name} oEmbed: ${res.error ?? `HTTP ${res.status}`}`);
	const data = JSON.parse(res.body) as Record<string, unknown>;
	const html = typeof data.html === "string" ? data.html : "";
	const body = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(html);
	if (!body) throw new Error(`${name} oEmbed: no text in the answer`);
	const handle = string(data.author_url, 300).replace(/\/+$/, "").split("/").pop()?.replace(/^@/, "") || url.split("/")[network === "x" ? 3 : 4];
	const last = [...html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].pop();
	const date = last && day(plain(last[1]));
	return {
		url,
		network,
		author: string(data.author_name, 200).replace(/\n/g, " ").replace(` (@${handle})`, "").slice(0, 100) || handle,
		handle,
		authorUrl: profile + encodeURIComponent(handle),
		text: plain(body[1]).slice(0, 5000),
		...(date && { date }),
	};
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const MARKS = {
	x: '<path d="M18.2 2.2h3.4l-7.4 8.5L23 22.2h-6.8l-5.3-7-6.1 7H1.4l7.9-9.1L1 2.2h7l4.8 6.4 5.4-6.4Zm-1.2 18h1.9L7 4.1H5l12 16.1Z"/>',
	bluesky: '<path d="M5.8 3.6C8.3 5.5 11 9.3 12 11.3c1-2 3.7-5.8 6.200-7.700 1.800-1.400 4.800-2.400 4.800 1 0 .7-.4 5.700-.6 6.500-.8 2.800-3.600 3.500-6.100 3.100 4.400.7 5.500 3.200 3.100 5.700-4.600 4.700-6.600-1.200-7.100-2.700-.1-.3-.1-.4-.3-.4s-.2.1-.3.4c-.5 1.500-2.500 7.400-7.100 2.700-2.400-2.500-1.300-5 3.100-5.700-2.500.4-5.300-.3-6.100-3.100C1.400 10.300 1 5.300 1 4.600c0-3.400 3-2.400 4.800-1Z"/>',
};

/** Links, @names and #tags get the link colour. The whole card is one link, so they are not links of their own. */
const rich = (text: string) =>
	text
		.split(/(https?:\/\/\S+|(?<![\w@#])[@#][\w.]*\w)/g)
		.map((part, i) => (i % 2 ? `<span>${esc(part)}</span>` : esc(part)))
		.join("");

/** A page that holds the card alone, made for an iframe. It loads nothing: no script, picture or font from anywhere. */
export function cardPage(answer: PostAnswer): string {
	const card =
		"missing" in answer
			? `<div class="card"><p class="text">${esc(answer.missing)}</p></div>`
			: `<a class="card" href="${esc(answer.url)}" target="_blank" rel="noopener noreferrer"><div class="head"><i aria-hidden="true">${esc([...answer.author][0].toUpperCase())}</i><div class="who"><b>${esc(answer.author)}</b><small>@${esc(answer.handle)}</small></div><svg viewBox="0 0 24 24" role="img" aria-label="${NETWORKS[answer.network].name}">${MARKS[answer.network]}</svg></div><p class="text">${rich(answer.text)}</p><small class="foot">${answer.date ? `<time datetime="${answer.date}">${new Date(`${answer.date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</time>` : ""}<span>Read it on ${NETWORKS[answer.network].name}</span></small></a>`;
	const title = "missing" in answer ? "Post not available" : `${answer.author} on ${NETWORKS[answer.network].name}`;
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#0b0d10);--ink:light-dark(#0f1419,#eef1f4);--mute:light-dark(#536471,#94a0ab);--line:light-dark(#dce1e6,#2b3137);--link:light-dark(#0b69b7,#5db3f5)}
body{margin:0;padding:8px;font:16px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
.card{display:block;box-sizing:border-box;max-width:560px;margin:auto;padding:18px 20px;border:1px solid var(--line);border-radius:16px;background:var(--bg);color:var(--ink);text-decoration:none}
a.card:hover{border-color:var(--mute)}a.card:focus-visible{outline:3px solid var(--link);outline-offset:2px}
.head{display:flex;align-items:center;gap:12px}.head i{flex:none;width:44px;height:44px;border-radius:50%;background:var(--ink);color:var(--bg);display:grid;place-items:center;font:700 19px/1 system-ui,sans-serif}
.who{flex:1;min-width:0;line-height:1.25}.who b,.who small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
svg{flex:none;width:22px;height:22px;fill:currentColor}small{font-size:14px;color:var(--mute)}
.text{margin:14px 0;font-size:20px;white-space:pre-wrap;overflow-wrap:anywhere}div>.text:only-child{margin:0;font-size:16px}.text span{color:var(--link)}
.foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 16px}.foot span{color:var(--link)}
</style></head><body>${card}</body></html>`;
}

// One public post from X or Bluesky, as facts and as a card (docs/adr/0001). Both networks answer oEmbed without a key, and
// both put the text in the first <p> and the date in the last link of the HTML they return. Only that is read: their HTML
// and scripts never reach a visitor. The photo, the check and the counts are extras from the address each network's own embed
// uses. When that one is silent, the card is drawn without them.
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
	/** Extras: not there when the network did not give them. X gives no reposts. */
	avatar?: string;
	verified?: true;
	replies?: number;
	reposts?: number;
	likes?: number;
}

/** `missing` is an answer (deleted, private, never there) and is cached; a network that does not answer throws. */
export type PostAnswer = (Post & { photo?: string }) | { missing: string };

type Extras = Pick<Post, "avatar" | "verified" | "replies" | "reposts" | "likes"> & {
	/** The profile picture itself, as a data: address, so that the card loads nothing. */
	photo?: string;
};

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

/** The address X's own embed reads. Not documented; the token is worked out the way its script does it. */
const xExtras = (id: string) =>
	`https://cdn.syndication.twimg.com/tweet-result?id=${id}&lang=en&token=${((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, "")}`;

/** Only these two places hold profile pictures. The small size of each is asked for. */
function avatarOf(value: unknown): string | undefined {
	if (typeof value !== "string" || value.length > 300) return undefined;
	if (/^https:\/\/pbs\.twimg\.com\/profile_images\/[\w./-]+$/.test(value)) return value.replace(/_normal(?=\.\w+$)/, "_bigger");
	if (/^https:\/\/cdn\.bsky\.app\/img\/avatar(_thumbnail)?\/plain\/[\w:.%-]+\/[\w@.-]+$/.test(value)) return value.replace("/img/avatar/", "/img/avatar_thumbnail/");
	return undefined;
}

const count = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : undefined);

/** Never throws: a post without its extras is still a post. */
async function readExtras(url: string, network: Post["network"], fetcher: Fetcher): Promise<Extras> {
	try {
		const [, , , a, b, c, d] = url.split("/");
		const [who, id] = network === "x" ? [a, c] : [b, d];
		const res = await fetcher(
			network === "x"
				? xExtras(id)
				: `https://public.api.bsky.app/xrpc/app.bsky.feed.getPostThread?depth=0&parentHeight=0&uri=${encodeURIComponent(`at://${who}/app.bsky.feed.post/${id}`)}`,
			{ userAgent: SITE.userAgent, accept: "application/json", maxBytes: 256 * 1024, maxRedirects: 1, timeoutMs: 4000 },
		);
		if (res.error || res.status !== 200) return {};
		const data = JSON.parse(res.body);
		const post = network === "x" ? data : data.thread?.post;
		const user = network === "x" ? post?.user : post?.author;
		if (!post || !user) return {};
		const avatar = avatarOf(network === "x" ? user.profile_image_url_https : user.avatar);
		const badge = user.verification;
		const verified = network === "x" ? user.is_blue_verified === true || user.verified === true : badge?.verifiedStatus === "valid" || badge?.trustedVerifierStatus === "valid";
		const found: Extras = {
			avatar,
			verified: verified || undefined,
			replies: count(network === "x" ? post.conversation_count : post.replyCount),
			reposts: count(post.repostCount),
			likes: count(network === "x" ? post.favorite_count : post.likeCount),
		};
		if (avatar) {
			const picture = await fetcher(avatar, { userAgent: SITE.userAgent, accept: "image/*", binary: true, maxBytes: 64 * 1024, maxRedirects: 1, timeoutMs: 3000 });
			const type = /^image\/(?:jpeg|png|webp)(?=;|$)/.exec(picture.headers["content-type"] ?? "")?.[0];
			if (!picture.error && picture.status === 200 && type && picture.bytes?.length && !picture.truncated)
				found.photo = `data:${type};base64,${Buffer.from(picture.bytes).toString("base64")}`;
		}
		return JSON.parse(JSON.stringify(found));
	} catch {
		return {};
	}
}

export async function readPost(url: string, fetcher: Fetcher): Promise<PostAnswer> {
	const network = url.startsWith("https://x.com/") ? "x" : "bluesky";
	const { name, oembed, profile } = NETWORKS[network];
	const extras = readExtras(url, network, fetcher);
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
		...(await extras),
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

const CHECK = "M22.25 12c0-1.43-.88-2.67-2.19-3.34.46-1.39.2-2.9-.81-3.91s-2.52-1.27-3.91-.81c-.66-1.31-1.91-2.19-3.34-2.19s-2.67.88-3.33 2.19c-1.4-.46-2.91-.2-3.92.81s-1.26 2.52-.8 3.91c-1.31.67-2.2 1.91-2.2 3.34s.89 2.67 2.2 3.34c-.46 1.39-.21 2.9.8 3.91s2.52 1.26 3.91.81c.67 1.31 1.91 2.19 3.34 2.19s2.68-.88 3.34-2.19c1.39.45 2.9.2 3.91-.81s1.27-2.52.81-3.91c1.31-.67 2.19-1.91 2.19-3.34zm-11.71 4.2L6.8 12.46l1.41-1.42 2.26 2.26 4.8-5.23 1.47 1.36-6.2 6.77z";
/** The row under a post: what it counts and its icon. A number the network did not give is left out, never shown as 0. */
const COUNTS = [
	["replies", "M1.751 10c0-4.42 3.584-8 8.005-8h4.366c4.49 0 8.129 3.64 8.129 8.13 0 2.96-1.607 5.68-4.196 7.11l-8.054 4.46v-3.69h-.067c-4.49.1-8.183-3.51-8.183-8.01zm8.005-6c-3.317 0-6.005 2.69-6.005 6 0 3.37 2.77 6.08 6.138 6.01l.351-.01h1.761v2.3l5.087-2.81c1.951-1.08 3.163-3.13 3.163-5.36 0-3.39-2.744-6.13-6.129-6.13H9.756z"],
	["reposts", "M4.5 3.88l4.432 4.14-1.364 1.46L5.5 7.55V16c0 1.1.896 2 2 2H13v2H7.5c-2.209 0-4-1.79-4-4V7.55L1.432 9.48.068 8.02 4.5 3.88zM16.5 6H11V4h5.5c2.209 0 4 1.79 4 4v8.45l2.068-1.93 1.364 1.46-4.432 4.14-4.432-4.14 1.364-1.46 2.068 1.93V8c0-1.1-.896-2-2-2z"],
	["likes", "M16.697 5.5c-1.222-.06-2.679.51-3.89 2.16l-.805 1.09-.806-1.09C9.984 6.01 8.526 5.44 7.304 5.5c-1.243.07-2.349.78-2.91 1.91-.552 1.12-.633 2.78.479 4.82 1.074 1.97 3.257 4.27 7.129 6.61 3.87-2.34 6.052-4.64 7.126-6.61 1.111-2.04 1.03-3.7.477-4.82-.561-1.13-1.666-1.84-2.908-1.91zm4.187 7.69c-1.351 2.48-4.001 5.12-8.379 7.67l-.503.3-.504-.3c-4.379-2.55-7.029-5.19-8.382-7.67-1.36-2.5-1.41-4.86-.514-6.67.887-1.79 2.647-2.91 4.601-3.01 1.651-.09 3.368.56 4.798 2.01 1.429-1.45 3.146-2.1 4.796-2.01 1.954.1 3.714 1.22 4.601 3.01.896 1.81.846 4.17-.514 6.67z"],
] as const;
const short = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const icon = (path: string, more = 'aria-hidden="true"') => `<svg viewBox="0 0 24 24" ${more}><path d="${path}"/></svg>`;

function postCard(post: Post & { photo?: string }): string {
	const { name } = NETWORKS[post.network];
	const face = post.photo ? `<img class="face" src="${esc(post.photo)}" alt="">` : `<i class="face" aria-hidden="true">${esc([...post.author][0].toUpperCase())}</i>`;
	const check = post.verified ? icon(CHECK, 'class="check" role="img" aria-label="Verified account"') : "";
	const date = post.date
		? `<span class="dot">·</span><time datetime="${post.date}">${new Date(`${post.date}T00:00:00Z`).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</time>`
		: "";
	const counts = COUNTS.flatMap(([key, path]) => {
		const n = post[key];
		return n === undefined ? [] : [`<span class="n" role="img" aria-label="${n} ${n === 1 ? (key === "replies" ? "reply" : key.slice(0, -1)) : key}">${icon(path)}${short(n)}</span>`];
	}).join("");
	return `<a class="card ${post.network}" href="${esc(post.url)}" target="_blank" rel="noopener noreferrer">${face}<div class="main"><div class="head"><b>${esc(post.author)}</b>${check}<span class="at">@${esc(post.handle)}</span>${date}<svg class="mark" viewBox="0 0 24 24" role="img" aria-label="${name}">${MARKS[post.network]}</svg></div><p class="text">${rich(post.text)}</p>${counts && `<div class="counts">${counts}</div>`}</div></a>`;
}

/** A page that holds the card alone, made for an iframe. It loads nothing: no script, picture or font from anywhere. */
export function cardPage(answer: PostAnswer): string {
	const card = "missing" in answer ? `<div class="card"><p class="text">${esc(answer.missing)}</p></div>` : postCard(answer);
	const title = "missing" in answer ? "Post not available" : `${answer.author} on ${NETWORKS[answer.network].name}`;
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title><style>
:root{color-scheme:light dark;--bg:light-dark(#fff,#000);--ink:light-dark(#0f1419,#e7e9ea);--mute:light-dark(#536471,#8b9197);--line:light-dark(#cfd9de,#2f3336);--link:light-dark(#006fd6,#1d9bf0);--over:light-dark(#f7f9f9,#080808)}
body{margin:0;padding:8px;font:15px/20px -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
.card{display:flex;gap:8px;box-sizing:border-box;max-width:598px;margin:auto;padding:12px 16px;border:1px solid var(--line);border-radius:16px;background:var(--bg);color:var(--ink);text-decoration:none}
a.card:hover{background:var(--over)}a.card:focus-visible{outline:3px solid var(--link);outline-offset:2px}
.face{flex:none;width:40px;height:40px;border-radius:50%;object-fit:cover;background:var(--ink);color:var(--bg);display:grid;place-items:center;font:700 17px/1 system-ui,sans-serif}.bluesky i.face{background:#0069cc;color:#fff}
.main{flex:1;min-width:0}.head{display:flex;align-items:center;gap:4px;color:var(--mute);white-space:nowrap}.head b,.at{overflow:hidden;text-overflow:ellipsis}.head b{color:var(--ink);flex:0 1 auto}.at{flex:0 4 auto;min-width:3ch}time{flex:none}
svg{flex:none;fill:currentColor}.check{width:18px;height:18px;color:#1d9bf0}.mark{width:18px;height:18px;margin-left:auto;color:var(--ink)}.bluesky .mark{color:#0085ff}
.text{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.text span{color:var(--link)}
.counts{display:flex;gap:16px;max-width:425px;margin-top:12px;color:var(--mute);font-size:13px;line-height:19px}.n{display:flex;flex:1;align-items:center;gap:6px}.n svg{width:18.75px;height:18.75px}
</style></head><body>${card}</body></html>`;
}

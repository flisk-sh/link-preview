// Link Preview Check on the reusable parts: one MCP tool and one API route around checkLinkPreview, one for the picture of a checked
// page, one route for a post on X,
// Bluesky, Hacker News or Reddit, and the count of tool calls.
import { createChecker, type SharedCache } from "../core/checker";
import { RateLimiter, rateKey, Slots } from "../core/guard";
import { type App, json, SECURITY_HEADERS } from "../core/http";
import type { Fetcher } from "../core/net";
import { checkLinkPreview, readPicture, target } from "./check";
import { cardPage, postTarget, readPost } from "./post";
import { reportText } from "./report";
import { SITE } from "./site";

const BAD_URL = "Give a public web address in url, for example example.com/blog/post.";

const BAD_POST = "Give the address of one post on X, Bluesky, Hacker News or Reddit in url, for example https://x.com/jack/status/20.";

/** The card may stand in a frame on any site: it is one link, with nothing to press by mistake. */
const { "x-frame-options": _, ...FRAMED } = SECURITY_HEADERS;
const CARD_HEADERS = {
	...FRAMED,
	"content-security-policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors *",
	"content-type": "text/html; charset=utf-8",
	"cache-control": "public, max-age=600",
};

const INSTRUCTIONS =
	"Use check_link_preview when someone asks why a shared link looks broken, has no image or shows the wrong title in Slack, X (Twitter), LinkedIn, Facebook, WhatsApp, Discord or iMessage, or wants to check Open Graph and Twitter card tags before sharing. It reads one public page's head and the start of its preview image, and returns a 0-100 score, problems per platform and the meta tags to paste. It does not run JavaScript, cannot see private or logged-in pages, and cannot see what an app has cached.";

const TOOL = {
	name: "check_link_preview",
	title: "Check a link preview",
	description:
		"Use when a shared link looks broken, has no image or the wrong text in Slack, X, LinkedIn, Facebook, WhatsApp, Discord or iMessage, or to check Open Graph and Twitter card tags. Reads the page's <head> and the first bytes of og:image (type, dimensions, size) without running JavaScript. Returns the preview fields, a 0-100 score, problems per platform and the exact meta tags to paste.",
	inputSchema: {
		type: "object",
		properties: {
			url: {
				type: "string",
				description: "A public page address, for example https://example.com/blog/post",
			},
			fresh: {
				type: "boolean",
				description:
					"Set to true to check again after the page changed. Without it, a result up to 10 minutes old may be returned.",
			},
		},
		required: ["url"],
	},
	annotations: {
		title: "Check a link preview",
		readOnlyHint: true,
		destructiveHint: false,
		idempotentHint: true,
		openWorldHint: true,
	},
};

export function createApp(deps: {
	fetcher: Fetcher;
	cache?: SharedCache;
	dayWait?: () => Promise<number>;
	/** The number of MCP tool calls so far; undefined when it cannot be read. */
	total?(): Promise<number | undefined>;
}): App {
	const check = createChecker((url) => checkLinkPreview(url, deps.fetcher), {
		cache: deps.cache,
		dayWait: deps.dayWait,
	});
	const post = createChecker((key) => readPost(key.slice("post:".length), deps.fetcher), {
		cache: deps.cache,
		dayWait: deps.dayWait,
	});
	const pictures = new RateLimiter(120, 3600_000);
	const pictureSlots = new Slots(4);
	return {
		mcp: (ip) => ({
			info: { name: SITE.id, title: `${SITE.name} MCP`, version: SITE.version },
			instructions: INSTRUCTIONS,
			tools: [
				{
					definition: TOOL,
					async run(args) {
						const url = target(args.url);
						if (!url) return { error: BAD_URL };
						const report = await check(url, ip, args.fresh === true);
						return "score" in report ? reportText(report) : { error: report.error };
					},
				},
			],
		}),
		api: {
			// What GEL's endowment check reads.
			"/api/count": async () => {
				const made = await deps.total?.();
				return made === undefined ? json({ error: "Count unavailable" }, 503) : json({ made });
			},
			"/api/check": async (request, ip) => {
				const url = target(request.searchParams.get("url"));
				if (!url) return json({ error: BAD_URL }, 400);
				const report = await check(url, ip, request.searchParams.get("fresh") === "1");
				return "score" in report
					? json(report)
					: json({ error: report.error }, report.status, {
							"retry-after": String(report.retryAfter),
						});
			},
			// The picture of a checked page, so that our previews show it without sending the visitor's browser to that site.
			// It takes the page, not a picture's address: only what a page names as its preview comes through here (docs/adr/0002).
			"/api/image": async (request, ip) => {
				const url = target(request.searchParams.get("url"));
				if (!url) return json({ error: BAD_URL }, 400);
				const key = new Request(`https://cache.invalid/v1/image?key=${encodeURIComponent(url)}`);
				const kept = await deps.cache?.match(key).catch(() => undefined);
				if (kept) return kept;
				const report = await check(url, ip);
				if (!("score" in report))
					return json({ error: report.error }, report.status, { "retry-after": String(report.retryAfter) });
				const image = report.preview.image;
				if (!image?.url || image.error) return json({ error: "This page has no picture that can be shown." }, 404);
				const wait = pictures.hit(rateKey(ip));
				if (wait)
					return json({ error: `Too many pictures. Try again in ${wait} seconds.` }, 429, { "retry-after": String(wait) });
				const address = image.url;
				const answer = await pictureSlots.run(async () => ({ picture: await readPicture(address, deps.fetcher) }));
				if (!answer) return json({ error: "Busy. Try again in a few seconds." }, 503, { "retry-after": "5" });
				if (!answer.picture) return json({ error: "This page has no picture that can be shown." }, 404);
				const response = new Response(answer.picture.bytes as Uint8Array<ArrayBuffer>, {
					headers: {
						...SECURITY_HEADERS,
						"content-type": answer.picture.type,
						// Other sites cannot use this as their picture host.
						"cross-origin-resource-policy": "same-origin",
						"cache-control": "public, max-age=600",
					},
				});
				await deps.cache?.put(key, response.clone()).catch(() => {});
				return response;
			},
			// A post on X, Bluesky, Hacker News or Reddit as facts, or with format=card as a page for an iframe (docs/adr/0001).
			"/api/post": async (request, ip) => {
				const url = postTarget(request.searchParams.get("url"));
				if (!url) return json({ error: BAD_POST }, 400);
				const answer = await post(`post:${url}`, ip).catch((error) => {
					console.error(error);
					return { error: "The network did not answer. Try again in a minute.", status: 502, retryAfter: 60 };
				});
				if ("error" in answer)
					return json({ error: answer.error }, answer.status, { "retry-after": String(answer.retryAfter) });
				const status = "missing" in answer ? 404 : 200;
				if (request.searchParams.get("format") === "card")
					return new Response(cardPage(answer), { status, headers: CARD_HEADERS });
				if ("missing" in answer) return json({ error: answer.missing }, status);
				const { photo: _, ...facts } = answer;
				return json(facts);
			},
		},
	};
}

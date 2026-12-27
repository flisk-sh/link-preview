import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { route } from "../src/core/http";
import { safeFetch } from "../src/core/net";
import { createApp } from "../src/product/app";
import { cardPage, postTarget } from "../src/product/post";

const resolve = (async () => [{ address: "93.184.216.34", family: 4 }]) as never;
const app = () => createApp({ fetcher: (url, options) => safeFetch(url, { ...options, resolve, pin: false }) });
const POST = "https://x.com/forgebitz/status/1963921086392729692";

// X's shape is in its docs: https://docs.x.com/x-for-websites/oembed-api. Bluesky puts the handle in the name and an ISO time in the link.
const X = {
	author_name: "Klaas",
	author_url: "https://twitter.com/forgebitz",
	html: `<blockquote class="twitter-tweet"><p lang="en" dir="ltr">i changed all our &quot;loading...&quot; states to &quot;thinking..&quot;<br><br>we are an agentic AI startup now</p>&mdash; Klaas (@forgebitz) <a href="https://twitter.com/forgebitz/status/1963921086392729692?ref_src=twsrc%5Etfw">September 5, 2025</a></blockquote>`,
};
const BSKY = {
	author_name: "Ana <b> (@ana.example)",
	author_url: "https://bsky.app/profile/ana.example",
	html: `<blockquote class="bluesky-embed"><p lang="en">hi &lt;script&gt;alert(1)&lt;/script&gt; <a href="#">#tag</a></p>&mdash; Ana (<a href="https://bsky.app/profile/did:plc:1">@ana.example</a>) <a href="https://bsky.app/profile/x/post/3k">2026-01-03T10:00:00.000Z</a></blockquote>`,
};

function network(answer: () => Response) {
	const seen: string[] = [];
	spyOn(globalThis, "fetch").mockImplementation((async (input: URL) => {
		seen.push(String(input));
		return answer();
	}) as never);
	return seen;
}
afterEach(() => (globalThis.fetch as unknown as { mockRestore?: () => void }).mockRestore?.());
const get = (url: string, more = "", a = app()) =>
	route(new Request(`https://link-preview.flisk.si/api/post?url=${encodeURIComponent(url)}${more}`), a);

test("only the address of one post is taken, and it is written one way", () => {
	expect(postTarget("twitter.com/forgebitz/status/1963921086392729692?s=20")).toBe(POST);
	expect(postTarget("https://mobile.twitter.com/a/status/1/photo/1")).toBe("https://x.com/a/status/1");
	expect(postTarget("https://bsky.app/profile/ana.example/post/3kabc")).toBe("https://bsky.app/profile/ana.example/post/3kabc");
	for (const bad of ["https://x.com/forgebitz", "https://x.com.evil.example/a/status/1", "https://example.com/a/status/1", "javascript:alert(1)", "", null])
		expect(postTarget(bad)).toBeUndefined();
});

describe("GET /api/post", () => {
	test("gives the facts of a post on X, asks X once and then answers from the cache", async () => {
		const seen = network(() => Response.json(X));
		const a = app();
		const first = await get(POST, "", a);
		expect(first.status).toBe(200);
		expect(await first.json()).toEqual({
			url: POST,
			network: "x",
			author: "Klaas",
			handle: "forgebitz",
			authorUrl: "https://x.com/forgebitz",
			text: 'i changed all our "loading..." states to "thinking.."\n\nwe are an agentic AI startup now',
			date: "2025-09-05",
		});
		await get(`${POST}?s=20`, "", a);
		expect(seen).toEqual([`https://publish.x.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent(POST)}`]);
	});

	test("the card has the post as text, and nothing in the post becomes markup", async () => {
		network(() => Response.json(BSKY));
		const res = await get("https://bsky.app/profile/ana.example/post/3k", "&format=card");
		const html = await res.text();
		expect(res.headers.get("content-type")).toContain("text/html");
		expect(res.headers.get("x-frame-options")).toBeNull();
		expect(res.headers.get("content-security-policy")).toContain("frame-ancestors *");
		expect(html).not.toMatch(/<script|<b>Ana <b>/);
		expect(html).toContain("&#60;script&#62;");
		expect(html).toContain("<span>#tag</span>");
		expect(html).toContain("3 January 2026");
		expect(html).toContain("<b>Ana &#60;b&#62;</b><small>@ana.example</small>");
	});

	test("a deleted post is 404, a network that is down is 502 and is not remembered", async () => {
		network(() => new Response("", { status: 404 }));
		expect((await get(POST)).status).toBe(404);
		const quiet = spyOn(console, "error").mockImplementation(() => {});
		let up = false;
		network(() => (up ? Response.json(X) : new Response("", { status: 503 })));
		const a = app();
		expect((await get(POST, "", a)).status).toBe(502);
		up = true;
		expect((await get(POST, "", a)).status).toBe(200);
		quiet.mockRestore();
	});

	test("anything else is 400 and asks nobody", async () => {
		const seen = network(() => Response.json(X));
		expect((await get("https://example.com")).status).toBe(400);
		expect(seen).toEqual([]);
	});
});

test("every other page of this site still refuses a frame", async () => {
	expect((await route(new Request("https://link-preview.flisk.si/api/check"), app())).headers.get("x-frame-options")).toBe("DENY");
	expect(cardPage({ missing: "gone" })).toContain("gone");
});

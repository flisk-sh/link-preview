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
	for (const bad of ["https://news.ycombinator.com/news?id=1", "https://news.ycombinator.com/item?id=a", "https://www.reddit.com/r/webdev/", "https://x.com/forgebitz", "https://x.com.evil.example/a/status/1", "https://example.com/a/status/1", "javascript:alert(1)", "", null])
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
		expect(html).toContain("Jan 3, 2026");
		expect(html).toContain('<b>Ana &#60;b&#62;</b><span class="at">@ana.example</span>');
	});

	const PIXEL = new Uint8Array([0xff, 0xd8, 0xff]);
	const embeds = (extras: unknown, picture = () => new Response(PIXEL, { headers: { "content-type": "image/jpeg" } })) =>
		spyOn(globalThis, "fetch").mockImplementation((async (input: URL) => {
			const u = String(input);
			if (u.includes("/oembed")) return Response.json(u.includes("bsky") ? BSKY : X);
			return /tweet-result|getPostThread/.test(u) ? Response.json(extras) : picture();
		}) as never);
	const PROFILE = "https://bsky.app/profile/ana.example/post/3k";
	const thread = (avatar: string) => ({ thread: { post: { replyCount: 1, repostCount: 0, likeCount: 9812, author: { avatar, verification: { verifiedStatus: "valid" } } } } });
	const FACE = "https://cdn.bsky.app/img/avatar/plain/did:plc:1/abc@jpeg";

	test("Bluesky gives a photo, a check and counts, and the card still loads nothing", async () => {
		embeds(thread(FACE));
		const a = app();
		const facts = await (await get(PROFILE, "", a)).json();
		expect(facts).toMatchObject({ avatar: FACE.replace("avatar/", "avatar_thumbnail/"), verified: true, replies: 1, reposts: 0, likes: 9812 });
		expect(facts).not.toHaveProperty("photo");
		const res = await get(PROFILE, "&format=card", a);
		const html = await res.text();
		expect(html).toContain('src="data:image/jpeg;base64,/9j/"');
		expect(html).toContain('aria-label="Verified account"');
		expect(html).toContain('aria-label="1 reply"');
		expect(html).toContain("9.8K");
		expect(html).not.toMatch(/src="http/);
		expect(res.headers.get("content-security-policy")).toContain("img-src data:;");
	});

	test("a picture from anywhere else, or one that is not a picture, is not used", async () => {
		embeds(thread("https://evil.example/a.jpg"));
		expect(await (await get(PROFILE)).json()).not.toHaveProperty("avatar");
		embeds(thread(FACE), () => new Response("<svg/>", { headers: { "content-type": "image/svg+xml" } }));
		expect(await (await get(PROFILE, "&format=card")).text()).toContain('<i class="face"');
	});

	test("X is asked for its oEmbed and nothing else, and no count is made up", async () => {
		const seen = network(() => Response.json(X));
		const html = await (await get(POST, "&format=card")).text();
		expect(seen).toHaveLength(1);
		expect(html).not.toContain('class="counts"');
	});

	// Real answers of https://hacker-news.firebaseio.com/v0/item/8863.json and 2921983, shortened.
	const STORY = { by: "dhouston", descendants: 71, id: 8863, score: 104, time: 1175714200, title: "My YC app: Dropbox - Throw away your USB drive", type: "story", url: "http://www.getdropbox.com/u/2/screencast.html" };
	const COMMENT = { by: "norvig", id: 2921983, text: "Aw shucks, guys ...<p>Tell you what, I&#x27;ll make a deal <script>", time: 1314211127, type: "comment" };

	test("a story and a comment on Hacker News", async () => {
		network(() => Response.json(STORY));
		const a = app();
		expect(await (await get("news.ycombinator.com/item?id=8863", "", a)).json()).toEqual({
			url: "https://news.ycombinator.com/item?id=8863", network: "hackernews", author: "dhouston", handle: "dhouston",
			authorUrl: "https://news.ycombinator.com/user?id=dhouston", title: STORY.title, link: STORY.url, text: "", date: "2007-04-04", replies: 71, likes: 104,
		});
		const card = await (await get("https://news.ycombinator.com/item?id=8863", "&format=card", a)).text();
		expect(card).toContain("(getdropbox.com)");
		expect(card).toContain("104 points by <b>dhouston</b>");
		expect(card).toContain("| 71 comments");
		network(() => Response.json(COMMENT));
		const facts = await (await get("https://news.ycombinator.com/item?id=2921983")).json();
		expect((facts as Record<string, unknown>).text).toBe("Aw shucks, guys ...\n\nTell you what, I'll make a deal");
		expect((facts as Record<string, unknown>)).not.toHaveProperty("likes");
	});

	test("a Hacker News item that is dead or was never there is 404", async () => {
		for (const item of [null, { ...STORY, dead: true }, { id: 1, deleted: true }]) {
			network(() => Response.json(item));
			expect((await get("https://news.ycombinator.com/item?id=1")).status).toBe(404);
		}
	});

	test("a Reddit post gives its title, author and subreddit; a refusal is not a deleted post", async () => {
		network(() => Response.json({ title: "Hi <b>", author_name: "ann", html: "<blockquote>" }));
		const a = app();
		const url = "https://old.reddit.com/r/webdev/comments/abc123/hi_there/?utm_source=x";
		expect(await (await get(url, "", a)).json()).toMatchObject({ url: "https://www.reddit.com/r/webdev/comments/abc123/hi_there/", network: "reddit", handle: "ann", community: "webdev", title: "Hi <b>", text: "" });
		expect(await (await get(url, "&format=card", a)).text()).toContain("Hi &#60;b&#62;");
		const quiet = spyOn(console, "error").mockImplementation(() => {});
		network(() => new Response("", { status: 403 }));
		expect((await get(url)).status).toBe(502);
		quiet.mockRestore();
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

// public/openapi.json and public/llms.txt are files, so Cloudflare serves them without running the Worker. These tests keep the
// description true: the same addresses as in the code, and answers of the shape it names.
import { expect, spyOn, test } from "bun:test";
import { readFileSync } from "node:fs";
import { CHECKS_A_DAY } from "../src/core/daily";
import { route } from "../src/core/http";
import type { Fetcher } from "../src/core/net";
import { createApp } from "../src/product/app";
import { SITE } from "../src/product/site";
import { doc, expectDescribed } from "./core/described";

test("the description names every API address, and no other", () => {
	const app = createApp({ fetcher: async () => Promise.reject() });
	expect(Object.keys(doc.paths).sort()).toEqual(Object.keys(app.api).sort());
	expect(doc.openapi).toBe("3.1.0");
	expect(doc.servers).toEqual([{ url: new URL(SITE.url).origin }]);
	expect(doc.info.description).toContain(`${CHECKS_A_DAY} a day`);
});

test("llms.txt links the description", () => {
	const text = readFileSync(new URL("../public/llms.txt", import.meta.url), "utf8");
	expect(text).toContain(`${new URL(SITE.url).origin}/openapi.json`);
});

const PAGES: Record<string, string> = {
	"https://a.example/": '<title>T</title><meta property="og:title" content="A"><meta property="og:image" content="/i.png"><meta name="twitter:card" content="summary"></head>',
	"https://bare.example/": "<title>Only a title</title></head>",
};
const POST = JSON.stringify({ author_name: "Ann", author_url: "https://x.com/ann", html: '<p>hi</p>&mdash; Ann <a href="#">September 5, 2025</a>' });
PAGES[`https://publish.x.com/oembed?omit_script=1&dnt=true&url=${encodeURIComponent("https://x.com/ann/status/1")}`] = POST;
const fetcher = (async (url: string) => ({
	status: PAGES[url] ? 200 : url.includes("down") ? 503 : 404,
	headers: { "content-type": "text/html" },
	finalUrl: url,
	body: PAGES[url] ?? "",
	truncated: false,
})) as unknown as Fetcher;

test("every answer is described", async () => {
	let wait = 0;
	let made: number | undefined = 3;
	const app = createApp({ fetcher, dayWait: async () => wait, total: async () => made });
	const get = (path: string) => route(new Request(`https://x.example${path}`), app);
	expect((await expectDescribed(await get("/api/check?url=a.example"), "/api/check", 200)).preview.image.declared).toBe("/i.png");
	expect((await expectDescribed(await get("/api/check?url=bare.example"), "/api/check", 200)).tags.length).toBeGreaterThan(0);
	expect((await expectDescribed(await get("/api/check?url=gone.example"), "/api/check", 200)).error).toContain("404");
	await expectDescribed(await get("/api/check?url=localhost"), "/api/check", 400);
	expect((await expectDescribed(await get("/api/post?url=x.com/ann/status/1"), "/api/post", 200)).date).toBe("2025-09-05");
	await expectDescribed(await get("/api/post?url=x.com/ann"), "/api/post", 400);
	await expectDescribed(await get("/api/post?url=x.com/ann/status/2"), "/api/post", 404);
	const said = spyOn(console, "error").mockImplementation(() => {});
	await expectDescribed(await get("/api/post?url=x.com/down/status/3"), "/api/post", 502);
	said.mockRestore();
	wait = 60;
	await expectDescribed(await get("/api/post?url=x.com/ann/status/4"), "/api/post", 429);
	await expectDescribed(await get("/api/check?url=new.example"), "/api/check", 429);
	await expectDescribed(await get("/api/count"), "/api/count", 200);
	made = undefined;
	await expectDescribed(await get("/api/count"), "/api/count", 503);
});

// The picture of a checked page, given to our own previews through this site (docs/adr/0002).
import { expect, test } from "bun:test";
import { route } from "../src/core/http";
import type { Fetcher } from "../src/core/net";
import { createApp } from "../src/product/app";
import { PICTURE_MAX_BYTES } from "../src/product/check";

const PNG = new Uint8Array(33);
PNG.set([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 4, 176, 0, 0, 2, 118]);
const SVG = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

function site(bytes: Uint8Array, more: object = {}) {
	const asked: string[] = [];
	const fetcher = (async (url: string, options: { maxBytes?: number }) => {
		asked.push(url);
		const page = url === "https://a.example/";
		return {
			status: page || url.endsWith("/i") ? 200 : 404,
			finalUrl: url,
			headers: { "content-type": page ? "text/html" : "text/html; charset=utf-8" },
			body: page ? '<title>T</title><meta property="og:image" content="/i"></head>' : "",
			bytes: page ? undefined : bytes,
			...(options.maxBytes === PICTURE_MAX_BYTES && more),
		};
	}) as unknown as Fetcher;
	const app = createApp({ fetcher });
	return { asked, get: (path: string) => route(new Request(`https://x.example${path}`), app) };
}

test("the picture comes with the type of its bytes, and only for our own pages", async () => {
	const { get } = site(PNG);
	const answer = await get("/api/image?url=a.example");
	expect([answer.status, answer.headers.get("content-type")]).toEqual([200, "image/png"]);
	expect(answer.headers.get("cross-origin-resource-policy")).toBe("same-origin");
	expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
	expect(new Uint8Array(await answer.arrayBuffer())).toEqual(PNG);
});

test("an SVG, a page and a picture that is too large are refused", async () => {
	expect((await site(SVG).get("/api/image?url=a.example")).status).toBe(404);
	expect((await site(new TextEncoder().encode("<!doctype html>")).get("/api/image?url=a.example")).status).toBe(404);
	expect((await site(PNG, { truncated: true }).get("/api/image?url=a.example")).status).toBe(404);
});

test("it takes a page, so a picture's own address gives nothing", async () => {
	const { asked, get } = site(PNG);
	expect((await get("/api/image?url=a.example/i")).status).toBe(404);
	expect(asked).toEqual(["https://a.example/i"]);
	expect((await get("/api/image?url=localhost")).status).toBe(400);
});

test("one address gets 120 pictures an hour", async () => {
	const { get } = site(PNG);
	for (let i = 0; i < 120; i++) await get("/api/image?url=a.example");
	const answer = await get("/api/image?url=a.example");
	expect(answer.status).toBe(429);
	expect(Number(answer.headers.get("retry-after"))).toBeGreaterThan(0);
});

// The page draws every network that the report names, and each has its logo.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PLATFORMS, score } from "../src/product/score";

const read = (name: string) => readFileSync(new URL(`../public/${name}`, import.meta.url), "utf8");
const html = read("index.html");
const js = read("previews.js");
const networks = Array.from(js.matchAll(/^\t\["(\w+)", "([^"]+)", \w+, "/gm), (m) => [m[1], m[2]]);

test("every platform of the report has a preview", () => {
	expect(PLATFORMS.filter((p) => !networks.some(([, name]) => name === p))).toEqual([]);
	expect(networks.map(([, name]) => name)).toContain("Hacker News");
	expect(networks.map(([, name]) => name)).toContain("Reddit");
});

test("every logo and icon is in the page", () => {
	const used = [...networks.map(([id]) => id), ...Array.from(js.matchAll(/icon\("(\w+)"\)/g), (m) => m[1])];
	for (const name of used) expect(html).toContain(`<symbol id="i-${name}"`);
});

test("every id the script asks for is in the page", () => {
	for (const [, id] of read("app.js").matchAll(/\$\("([\w-]+)"\)/g)) expect(html).toContain(`id="${id}"`);
});

test("a report says in which apps the picture shows", () => {
	const image = { declared: "https://a.example/i.png", fromOg: true, url: "https://a.example/i.png", type: "png" as const, width: 1200, height: 630 };
	const facts = { url: "https://a.example/", finalUrl: "https://a.example/", status: 200, head: { title: "T", meta: {} } };
	const shown = (more: object) => score({ ...facts, image: { ...image, ...more } }).platforms.filter((p) => p.picture).map((p) => p.platform);
	expect(shown({ bytes: 1000 })).toEqual([...PLATFORMS]);
	expect(shown({ bytes: 900 * 1024 })).toEqual(PLATFORMS.filter((p) => p !== "WhatsApp"));
	expect(shown({ type: "svg" })).toEqual([]);
	expect(score(facts).platforms.some((p) => p.picture)).toBe(false);
});

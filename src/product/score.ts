// Facts about a page to a report: preview fields, a 0-100 score, problems per platform and the tags to paste.
// Deterministic, no network. The size and dimension figures are what the platforms publish or are commonly observed
// to do; they change, and the README says so.
import type { Head } from "./head";
import type { ImageType } from "./image";

export interface Facts {
	url: string;
	finalUrl: string;
	status: number;
	/** Why the page could not be read. */
	error?: string;
	/** A caveat about how much was read. */
	note?: string;
	head: Head;
	image?: {
		declared: string;
		/** False when only twitter:image names it. */
		fromOg: boolean;
		url?: string;
		type?: ImageType;
		contentType?: string;
		width?: number;
		height?: number;
		bytes?: number;
		error?: string;
	};
}

export interface Check {
	id: string;
	points: number;
	max: number;
	/** What is wrong and exactly what to do; absent when the check passes. */
	problem?: string;
	fix?: string;
}

export const PLATFORMS = [
	"Slack",
	"X",
	"LinkedIn",
	"Facebook",
	"WhatsApp",
	"Discord",
	"iMessage",
] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface PlatformResult {
	platform: Platform;
	/** "unknown": nothing wrong was seen, but something could not be checked. */
	status: "ok" | "warn" | "broken" | "unknown";
	problems: string[];
	/** True when the app is expected to show the page's picture. */
	picture: boolean;
}

export interface Report {
	url: string;
	finalUrl: string;
	status: number;
	error?: string;
	note?: string;
	score: number;
	/** False when the checker was kept from reading the page: the score then says nothing about it. */
	scored: boolean;
	preview: {
		title?: string;
		description?: string;
		siteName?: string;
		url?: string;
		twitterCard?: string;
		themeColor?: string;
		image?: Facts["image"];
	};
	checks: Check[];
	platforms: PlatformResult[];
	/** HTML to paste into <head>: only the tags that are missing or wrong. */
	tags: string[];
}

const KB = 1024;
const MB = 1024 * KB;
const RASTER: ImageType[] = ["png", "jpeg", "gif", "webp"];

const size = (bytes: number) =>
	bytes >= MB ? `${(bytes / MB).toFixed(1)} MB` : `${Math.round(bytes / KB)} KB`;

export function escapeAttribute(value: string): string {
	return value
		.replace(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, " ")
		.replace(/&/g, "&amp;")
		.replace(/"/g, "&quot;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/`/g, "&#96;");
}

/** True when a failure may be about this checker only (blocked, rate limited, slow), not about the link. */
function unseen(error: string | undefined): boolean {
	return /HTTP (401|403|429|999|5\d\d)$|^no (complete )?answer|^could not connect/.test(error ?? "");
}

function check(
	id: string,
	max: number,
	points: number,
	problem?: string,
	fix?: string,
): Check {
	return points === max
		? { id, points, max }
		: { id, points, max, problem, fix };
}

function checks(facts: Facts): Check[] {
	const { head, image } = facts;
	const { meta } = head;
	const loads = Boolean(image && !image.error && image.type);
	const out: Check[] = [];

	out.push(
		check(
			"og:title",
			12,
			meta["og:title"] ? 12 : head.title ? 6 : 0,
			head.title
				? "No og:title; apps fall back to <title>."
				: "No og:title and no <title>.",
			"Add the og:title tag.",
		),
		check(
			"og:description",
			8,
			meta["og:description"] ? 8 : meta.description ? 4 : 0,
			meta.description
				? "No og:description; some apps fall back to the meta description."
				: "No og:description and no meta description.",
			"Add the og:description tag.",
		),
	);
	// Checks that cannot be judged without the one before are folded into it, so each miss is listed once.
	const rest = [
		check("twitter:card", 8, meta["twitter:card"] === "summary_large_image" ? 8 : meta["twitter:card"] ? 4 : 0,
			meta["twitter:card"]
				? "twitter:card is not summary_large_image, so X and Discord show a small thumbnail."
				: "No twitter:card, so X does not show a large image.",
			'Add <meta name="twitter:card" content="summary_large_image">.'),
		check("og:url", 3, meta["og:url"] ? 3 : 0, "No og:url.", "Add the og:url tag with the canonical address."),
		check("og:site_name", 3, meta["og:site_name"] ? 3 : 0, "No og:site_name.", "Add the og:site_name tag."),
	];
	if (!image)
		return [
			...out,
			check("og:image", 66, 0, "No og:image.",
				"Add the og:image tag with a full https address of a 1200x630 PNG or JPEG under 600 KB."),
			...rest,
		];
	out.push(
		check("og:image", 20, image.fromOg ? 20 : 8,
			"Only twitter:image is set; most apps read og:image.", "Add the og:image tag."),
		check("image-address", 8, /^https:\/\//i.test(image.declared) ? 8 : 0,
			/^http:/i.test(image.declared)
				? "The image address is http, not https."
				: "The image address is not an absolute https URL.",
			"Use a full address that starts with https:// in og:image."),
	);
	if (!loads)
		return [
			...out,
			check("image-loads", 38, 0, `The image could not be ${unseen(image.error) ? "verified by this checker" : "read"}: ${image.error ?? "unknown format"}.`,
				"Make the og:image address return a 1200x630 PNG or JPEG under 600 KB, with HTTP 200, to any client without a login or cookie."),
			...rest,
		];
	out.push(
		check("image-loads", 15, 15),
		check("image-format", 7, RASTER.includes(image.type as ImageType) ? 7 : 0,
			`The image is ${image.type?.toUpperCase()}, which several apps do not show.`,
			"Serve the preview image as PNG or JPEG."),
	);

	const { width = 0, height = 0, bytes } = image;
	const ratio = height ? width / height : 0;
	out.push(
		check(
			"image-dimensions",
			10,
			width >= 1200 && height >= 600 && ratio >= 1.7 && ratio <= 2.1
				? 10
				: !width || (width >= 600 && height >= 315)
					? 5
					: 0,
			width
				? `The image is ${width}x${height}; large cards want about 1200x630 (1.91:1).`
				: "The image dimensions could not be read from its first 256 KB.",
			width ? "Make the image 1200x630 pixels." : "Check that it is 1200x630; large metadata at the start of the file should be removed.",
		),
	);

	out.push(
		check("image-size", 6,
			bytes === undefined ? 3 : bytes <= 600 * KB ? 6 : bytes <= 5 * MB ? 3 : 0,
			bytes ? `The image is ${size(bytes)}; WhatsApp wants under 600 KB.` : "The server does not say how large the image is.",
			bytes ? "Compress the image below 600 KB." : "Serve the image with a Content-Length header and keep it below 600 KB."),
	);
	return [...out, ...rest];
}

/** What each platform shows wrong. "broken": no title or no picture. "warn": a card, but worse than it could be. */
function platforms(facts: Facts): PlatformResult[] {
	const { head, image } = facts;
	const { meta } = head;
	const hasTitle = Boolean(meta["og:title"] || meta["twitter:title"] || head.title);
	const hasText = Boolean(
		meta["og:description"] || meta["twitter:description"] || meta.description,
	);

	return PLATFORMS.map((platform) => {
		const broken: string[] = [];
		const warn: string[] = [];
		const unknown: string[] = [];
		let picture = false;
		const is = (...names: Platform[]) => names.includes(platform);
		if (unseen(facts.error))
			unknown.push(`Not checked: ${facts.error} to this checker. ${platform} may be treated differently.`);
		else if (facts.error) broken.push(`No preview: ${facts.error}.`);
		else {
			// With the head cut off, what was not found may only be further down.
			const absent = facts.note ? unknown : undefined;
			if (!hasTitle) (absent ?? broken).push("No title found.");
			if (!hasText) (absent ?? warn).push("No description found.");
			if (!image) (absent ?? broken).push("No image found: the link would show as text only.");
			else if (!image.fromOg && !is("X"))
				broken.push("Only twitter:image is set; add og:image.");
			else if (unseen(image.error))
				unknown.push(`The image could not be checked: ${image.error}.`);
			else if (image.error || !image.type)
				broken.push(`The image does not load: ${image.error ?? "unknown format"}.`);
			else {
				const { type, width, height, bytes, declared } = image;
				const before = broken.length;
				if (type === "svg") broken.push("SVG images are not shown.");
				if (type === "avif") warn.push("AVIF images are often not shown.");
				if (!/^https?:\/\//i.test(declared))
					warn.push("The image address is relative; use a full https URL.");
				else if (/^http:/i.test(declared))
					warn.push("The image address is http; it may be dropped.");
				if (width && height) {
					if (is("Facebook") && (width < 200 || height < 200))
						broken.push("The image is under 200x200, the smallest Facebook accepts.");
					else if (is("Facebook", "LinkedIn") && width < 1200)
						warn.push("The image is under 1200 px wide: it may be small or blurry.");
					if (is("X") && (width < 300 || height < 157))
						broken.push("The image is under 300x157, too small for a large card.");
					if (is("WhatsApp") && width < 300)
						warn.push("The image is under 300 px wide: no large preview.");
					if (is("WhatsApp") && width / height > 4)
						warn.push("The image is wider than 4:1.");
				}
				if (!width || !height) unknown.push("The image dimensions could not be read.");
				if (bytes === undefined && is("WhatsApp"))
					unknown.push("The image size is not stated by its server; WhatsApp wants under 600 KB.");
				if (bytes) {
					if (is("WhatsApp") && bytes > 600 * KB)
						broken.push(`The image is ${size(bytes)}; WhatsApp wants under 600 KB.`);
					if (is("X", "LinkedIn") && bytes > 5 * MB)
						broken.push(`The image is ${size(bytes)}, over the 5 MB limit.`);
					if (is("Facebook", "Discord", "Slack") && bytes > 8 * MB)
						broken.push(`The image is ${size(bytes)}, over about 8 MB.`);
					if (is("iMessage") && bytes > 10 * MB)
						broken.push(`The image is ${size(bytes)}, over about 10 MB.`);
				}
				picture = broken.length === before;
			}
			if (is("X", "Discord") && image && meta["twitter:card"] !== "summary_large_image")
				warn.push("Without twitter:card summary_large_image the image is not shown large.");
			if (is("WhatsApp") && (head.ogAt ?? 0) > 300 * KB)
				warn.push("The og: tags start after 300 KB of HTML; move them to the top of <head>.");
		}
		return {
			platform,
			status: broken.length ? "broken" : warn.length ? "warn" : unknown.length ? "unknown" : "ok",
			problems: [...broken, ...warn, ...unknown],
			picture,
		};
	});
}

/** The tags for every failing check, filled with the page's own values where it has them. */
function tags(facts: Facts, failed: Set<string>): string[] {
	const { head, image, finalUrl } = facts;
	const { meta } = head;
	const out: string[] = [];
	const add = (property: string, content: string, attribute = "property") =>
		out.push(`<meta ${attribute}="${property}" content="${escapeAttribute(content.slice(0, 300))}">`);
	const url = head.canonical ? new URL(head.canonical, finalUrl).href : finalUrl;
	const title = meta["og:title"] ?? head.title ?? "Your page title";

	if (failed.has("og:title")) add("og:title", title);
	if (failed.has("og:description"))
		add("og:description", meta.description ?? "One sentence that says what this page offers.");
	if (failed.has("og:url")) add("og:url", url);
	if (failed.has("og:site_name")) add("og:site_name", new URL(finalUrl).hostname.replace(/^www\./, ""));

	// Only what was seen to be wrong is replaced: an unreadable or unstated property is not a reason for a new file.
	const replace =
		!image ||
		(failed.has("image-loads") && !unseen(image.error)) ||
		failed.has("image-format") ||
		(failed.has("image-dimensions") && Boolean(image.width)) ||
		(failed.has("image-size") && image.bytes !== undefined);
	if (replace || failed.has("og:image") || failed.has("image-address")) {
		// A new file when the current one is unsuitable, else the current one by its full https address.
		const src =
			replace || !image?.url
				? new URL("/og.png", finalUrl.replace(/^http:/, "https:")).href
				: image.url.replace(/^http:/, "https:");
		out.push(`<meta property="og:image" content="${escapeAttribute(src)}">`);
		if (replace) {
			add("og:image:width", "1200");
			add("og:image:height", "630");
		}
		add("og:image:alt", title);
		if (meta["twitter:image"])
			out.push(`<meta name="twitter:image" content="${escapeAttribute(src)}">`);
	}
	if (failed.has("twitter:card")) add("twitter:card", "summary_large_image", "name");
	return out;
}

export function score(facts: Facts): Report {
	const { head, image, url, finalUrl, status, error } = facts;
	const { meta } = head;
	const list: Check[] = error
		? [
				{
					id: "page",
					points: 0,
					max: 100,
					problem: `The page could not be read: ${error}.`,
					fix: "Make the address return an HTML page with HTTP 200 to crawlers, without a login or bot challenge.",
				},
			]
		: checks(facts);
	const failed = new Set(list.filter((c) => c.points < c.max).map((c) => c.id));
	let safe = facts;
	// A canonical address that does not parse must not stop the report.
	if (head.canonical && !URL.canParse(head.canonical, finalUrl))
		safe = { ...facts, head: { ...head, canonical: undefined } };
	return {
		url,
		finalUrl,
		status,
		error,
		note: facts.note,
		scored: !unseen(error),
		score: list.reduce((sum, c) => sum + c.points, 0),
		preview: {
			title: (meta["og:title"] ?? meta["twitter:title"] ?? head.title)?.slice(0, 300),
			description: (
				meta["og:description"] ?? meta["twitter:description"] ?? meta.description
			)?.slice(0, 500),
			siteName: meta["og:site_name"]?.slice(0, 100),
			url: meta["og:url"]?.slice(0, 2000),
			twitterCard: meta["twitter:card"]?.slice(0, 50),
			themeColor: meta["theme-color"]?.slice(0, 50),
			image: image && { ...image, declared: image.declared.slice(0, 2000) },
		},
		checks: list,
		platforms: platforms(facts),
		// No tags after a cut-off head: they could duplicate ones that are there.
		tags: error || facts.note ? [] : tags(safe, failed),
	};
}

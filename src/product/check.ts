// Reads one page's head and the first bytes of its og:image. The only network access of the product.
import { type Fetcher, normalizeTarget } from "../core/net";
import { clean } from "../core/text";
import { headEnd, parseHead } from "./head";
import { sniffImage } from "./image";
import { type Facts, type Report, score } from "./score";
import { SITE } from "./site";

export const PAGE_MAX_BYTES = 1024 * 1024;
export const IMAGE_MAX_BYTES = 256 * 1024;
export const PICTURE_MAX_BYTES = 5 * 1024 * 1024;

/** An absolute http(s) address, or undefined. */
function absolute(href: string, base: string): string | undefined {
	try {
		const url = new URL(href, base);
		return /^https?:$/.test(url.protocol) && url.href.length <= 2000
			? url.href
			: undefined;
	} catch {
		return undefined;
	}
}

async function readImage(url: string, fetcher: Fetcher) {
	const response = await fetcher(url, {
		userAgent: SITE.userAgent,
		accept: "image/*,*/*;q=0.5",
		headers: { range: `bytes=0-${IMAGE_MAX_BYTES - 1}` },
		binary: true,
		maxBytes: IMAGE_MAX_BYTES,
		maxRedirects: 4,
		timeoutMs: 5000,
		// Enough once the dimensions are known.
		until: (_chunk, read) => sniffImage(read())?.width !== undefined,
	});
	if (response.error) return { error: response.error };
	if (response.status !== 200 && response.status !== 206)
		return { error: `the image answered HTTP ${response.status}` };
	const bytes = response.bytes ?? new Uint8Array();
	const info = sniffImage(bytes);
	const range = /\/(\d+)\s*$/.exec(response.headers["content-range"] ?? "");
	const length =
		response.status === 200 ? Number(response.headers["content-length"]) : 0;
	return {
		contentType: clean(response.headers["content-type"] ?? "", 80),
		...info,
		bytes: range ? Number(range[1]) : length > 0 ? length : undefined,
		...(!info && { error: "the address does not return a known image format" }),
	};
}

export async function checkLinkPreview(
	url: string,
	fetcher: Fetcher,
): Promise<Report> {
	const page = await fetcher(url, {
		userAgent: SITE.userAgent,
		accept: "text/html,application/xhtml+xml,*/*;q=0.5",
		maxBytes: PAGE_MAX_BYTES,
		maxRedirects: 4,
		timeoutMs: 6000,
		until: headEnd(),
	});
	const type = page.headers["content-type"] ?? "";
	const facts: Facts = {
		url,
		finalUrl: page.finalUrl,
		status: page.status,
		head: { meta: {} },
	};
	if (page.error) facts.error = page.error;
	else if (page.status < 200 || page.status >= 300)
		facts.error = `the page answered HTTP ${page.status}`;
	else if (type && !/html/i.test(type))
		facts.error = "the address is not an HTML page";
	else {
		facts.head = parseHead(page.body);
		// Cut before the head ended: tags further down were never seen, so say that rather than "missing".
		if (facts.head.capped)
			facts.note = "The head has more tags than this checker reads; tags after the limit count as missing.";
		else if (page.truncated && !/<\/head\s*>/i.test(page.body))
			facts.note = `Only the first ${PAGE_MAX_BYTES / 1024} KB were read and the head had not ended; tags after that count as missing.`;
	}

	const { meta, base } = facts.head;
	const declared =
		meta["og:image"] ?? meta["og:image:url"] ?? meta["og:image:secure_url"];
	const image = declared ?? meta["twitter:image"] ?? meta["twitter:image:src"];
	if (image && !facts.error) {
		const root = (base && absolute(base, page.finalUrl)) || page.finalUrl;
		const resolved = absolute(image, root);
		facts.image = {
			declared: image,
			fromOg: declared !== undefined,
			url: resolved,
			...(resolved
				? await readImage(resolved, fetcher)
				: { error: "not a web address" }),
		};
	}
	return score(facts);
}

/** The picture of a page's preview, whole, for the previews on our own page. Undefined when a browser should not be given it. */
export async function readPicture(
	url: string,
	fetcher: Fetcher,
): Promise<{ type: string; bytes: Uint8Array } | undefined> {
	const response = await fetcher(url, {
		userAgent: SITE.userAgent,
		accept: "image/*",
		binary: true,
		maxBytes: PICTURE_MAX_BYTES,
		maxRedirects: 4,
		timeoutMs: 8000,
	});
	if (response.error || response.status !== 200 || response.truncated || !response.bytes) return undefined;
	// The type comes from the bytes, never from the site. An SVG can hold a script, and no app shows one.
	const type = sniffImage(response.bytes)?.type;
	return type && type !== "svg" ? { type: `image/${type}`, bytes: response.bytes } : undefined;
}

/** The address a visitor means, or undefined. The result is also the cache key. */
export function target(input: unknown): string | undefined {
	if (typeof input !== "string" || input.length > 2000) return undefined;
	return normalizeTarget(input)?.href;
}

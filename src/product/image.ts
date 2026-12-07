// Type and dimensions of an image from its first bytes. Nothing is decoded.

export type ImageType = "png" | "jpeg" | "gif" | "webp" | "avif" | "svg";

export interface ImageInfo {
	type: ImageType;
	width?: number;
	height?: number;
}

export function sniffImage(b: Uint8Array): ImageInfo | undefined {
	const text = (from: number, length: number) =>
		String.fromCharCode(...b.subarray(from, from + length));
	const u16 = (i: number) => (b[i] << 8) | b[i + 1];
	const u32 = (i: number) => u16(i) * 65536 + u16(i + 2);
	const le16 = (i: number) => b[i] | (b[i + 1] << 8);
	const le24 = (i: number) => le16(i) | (b[i + 2] << 16);

	if (b[0] === 0x89 && text(1, 3) === "PNG")
		return b.length >= 24
			? { type: "png", width: u32(16), height: u32(20) }
			: { type: "png" };
	if (text(0, 4) === "GIF8")
		return b.length >= 10
			? { type: "gif", width: le16(6), height: le16(8) }
			: { type: "gif" };
	if (b[0] === 0xff && b[1] === 0xd8) {
		// Walk the segments to the start-of-frame one, which carries the size; EXIF data often comes first.
		let i = 2;
		while (i + 9 <= b.length && b[i] === 0xff) {
			const marker = b[i + 1];
			if (marker === 0xff) {
				i++;
				continue;
			}
			if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
				return { type: "jpeg", width: u16(i + 7), height: u16(i + 5) };
			if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) i += 2;
			else i += 2 + u16(i + 2);
		}
		return { type: "jpeg" };
	}
	if (text(0, 4) === "RIFF" && text(8, 4) === "WEBP") {
		const chunk = text(12, 4);
		if (b.length < 30) return { type: "webp" };
		if (chunk === "VP8X")
			return { type: "webp", width: le24(24) + 1, height: le24(27) + 1 };
		if (chunk === "VP8 ")
			return {
				type: "webp",
				width: le16(26) & 0x3fff,
				height: le16(28) & 0x3fff,
			};
		if (chunk === "VP8L") {
			const bits = le24(21) + b[24] * 0x1000000;
			return {
				type: "webp",
				width: (bits & 0x3fff) + 1,
				height: ((bits >>> 14) & 0x3fff) + 1,
			};
		}
		return { type: "webp" };
	}
	if (text(4, 4) === "ftyp" && /avif|avis/.test(text(8, 24))) {
		for (let i = 12; i + 16 <= b.length; i++)
			if (b[i] === 0x69 && text(i, 4) === "ispe")
				return { type: "avif", width: u32(i + 8), height: u32(i + 12) };
		return { type: "avif" };
	}
	const start = new TextDecoder().decode(b.subarray(0, 1000)).trimStart();
	if (/^(<\?xml[\s\S]*?)?(<!--[\s\S]*?-->\s*|<!DOCTYPE svg[^>]*>\s*)*<svg[\s>]/i.test(start))
		return { type: "svg" };
	return undefined;
}

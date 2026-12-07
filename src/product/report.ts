// A report as the text a model reads. Everything the page wrote stays inside blocks marked as data.
import { clean, untrusted } from "../core/text";
import type { Report } from "./score";

export function reportText(report: Report): string {
	const { preview } = report;
	const image = preview.image;
	const field = (name: string, value?: string) =>
		`${name}: ${value ? JSON.stringify(clean(value)) : "(missing)"}`;
	const out = [
		report.scored
			? `Link preview score: ${report.score}/100`
			: `Link preview score: not available. This checker could not read the page (${report.error}), so nothing is known about its tags.`,
		"",
	];

	if (report.note) out.push(report.note, "");

	out.push(
		untrusted("the checked page", [
			field("address", report.finalUrl),
			field("title", preview.title),
			field("description", preview.description),
			field("site name", preview.siteName),
			field("twitter:card", preview.twitterCard),
			field("image", image?.url ?? image?.declared),
		]),
	);
	if (image?.type)
		out.push(
			`Image: ${image.type}, ${image.width ? `${image.width}x${image.height}` : "dimensions unknown"}, ${image.bytes ? `${Math.round(image.bytes / 1024)} KB` : "size unknown"}.`,
		);

	out.push("", "By platform:");
	for (const p of report.platforms)
		out.push(`- ${p.platform}: ${p.status}${p.problems.length ? `. ${p.problems.join(" ")}` : ""}`);

	const failed = report.checks.filter((c) => c.points < c.max);
	if (failed.length && report.scored) {
		out.push("", "Fixes, most points first:");
		for (const c of failed.sort((a, b) => b.max - b.points - (a.max - a.points)))
			out.push(`- [+${c.max - c.points}] ${c.problem} ${c.fix}`);
	}
	if (report.tags.length) {
		out.push(
			"",
			"Paste into <head>, replacing any tag with the same name. Check the placeholder texts, and create /og.png (1200x630, under 600 KB) if it is named and does not exist.",
			untrusted("the checked page, inside suggested tags", report.tags, "html"),
		);
	}
	out.push(
		"",
		"Apps keep old previews for hours or days; after a fix, use the platform's own debugger or add a query string to the link. This check cannot see what each app actually renders.",
	);
	return out.join("\n");
}

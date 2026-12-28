// Everything from the checked page goes in as text; there is no innerHTML here.
import { el, icon, NETWORKS } from "./previews.js";

const $ = (id) => document.getElementById(id);
/** What /api/image gives at most (PICTURE_MAX_BYTES in src/product/check.ts). */
const PICTURE_MAX = 5 * 1024 * 1024;
const LABEL = { ok: "Looks good", warn: "Could be better", broken: "Broken", unknown: "Not checked" };

/** What the page gives every network: undefined (placeholders) when nothing was read. */
function given(report) {
	if (!report?.scored) return undefined;
	const { preview, error, finalUrl } = report;
	const url = new URL(finalUrl);
	return {
		title: error ? undefined : preview.title,
		desc: preview.description,
		site: preview.siteName,
		host: url.host.replace(/^www\./, ""),
		url: url.href,
		color: preview.themeColor,
		large: preview.twitterCard === "summary_large_image",
	};
}

/** Draws every preview: placeholders without a report, and moving ones while a check runs. */
function draw(report, waiting = false) {
	const page = given(report);
	const image = report?.preview.image;
	const shows = page && !report.error && image?.url && !image.error && image.type !== "svg";
	// The picture comes through this site, so that the visitor's browser never asks the checked site for anything.
	const src = `/api/image?url=${encodeURIComponent(report?.url ?? "")}`;
	$("previews").replaceChildren(
		...NETWORKS.map(([id, name, network, color, tip]) => {
			const said = report?.platforms.find((p) => p.platform === name);
			const pic = shows && said?.picture !== false ? src : undefined;
			const logo = icon(id);
			if (color) logo.style.color = color;
			const shot = el("div", `shot ${id}${waiting ? " wait" : ""}`, ...network(page && { ...page, pic }));
			if (!page) shot.setAttribute("aria-hidden", "true");
			const problems = [...(said?.problems ?? []), ...(tip && (!report || (page && (id !== "linkedin" || pic))) ? [tip] : [])];
			return el("li", "",
				el("div", "lab", logo, el("h3", "", name), said ? el("span", `st ${said.status}`, LABEL[said.status]) : ""),
				shot,
				problems.length ? el("ul", "why", ...problems.map((p) => el("li", "", p))) : "");
		}),
	);
}

function facts(image, report) {
	if (!image) return report.scored && !report.error && !report.note ? "The page names no picture." : "";
	if (image.error) return `Picture: ${image.error}.`;
	return `Picture: ${[image.type?.toUpperCase(), image.width && `${image.width}x${image.height}`, image.bytes && `${Math.round(image.bytes / 1024)} KB`].filter(Boolean).join(", ")}.${image.bytes >= PICTURE_MAX ? " Over 5 MB, so the previews here stay grey." : ""}`;
}

function show(report) {
	draw(report);
	const said = report.note ?? report.error ?? "";
	$("status").textContent = said && `${said[0].toUpperCase()}${said.slice(1).replace(/\.$/, "")}.`;
	$("score").replaceChildren(...(report.scored ? [el("b", "", String(report.score)), " of 100"] : ["Not scored"]));
	$("facts").textContent = facts(report.preview.image, report);
	const failed = report.scored ? report.checks.filter((c) => c.points < c.max).sort((a, b) => b.max - b.points - (a.max - a.points)) : [];
	$("fixes").replaceChildren(...failed.map((c) => el("li", "", c.problem, el("span", "", c.fix), el("b", "", `+${c.max - c.points}`))));
	$("paste").hidden = !report.tags.length;
	$("tags").textContent = report.tags.join("\n");
	$("copy").textContent = "Copy";
	$("to-fixes").hidden = $("result").hidden = !failed.length;
	$("verdict").hidden = false;
	$("score").focus({ preventScroll: true });
}

// The address of one post gets its card instead of a check: nobody can change the tags of someone else's post.
const POST = /^(https?:\/\/)?((www|mobile)\.)?((x|twitter)\.com\/\w+\/status\/\d|bsky\.app\/profile\/[^/]+\/post\/|news\.ycombinator\.com\/item\?|((old|new|np)\.)?reddit\.com\/r\/\w+\/comments\/)/i;

async function showPost(address) {
	const src = `/api/post?url=${encodeURIComponent(address)}`;
	const response = await fetch(src);
	const body = await response.json();
	if (!response.ok) throw new Error(body.error);
	const frame = $("post-card");
	$("post").hidden = false;
	$("previews").hidden = true;
	$("shown-heading").textContent = "The post";
	await new Promise((done) => {
		frame.onload = done;
		frame.src = `${src}&format=card`;
	});
	const fit = () => {
		frame.style.height = "0";
		frame.style.height = `${frame.contentDocument.documentElement.scrollHeight}px`;
	};
	fit();
	window.onresize = fit;
	$("status").textContent = "";
	$("post-tag").textContent =
		`<iframe src="${location.origin}/api/post?url=${encodeURIComponent(body.url)}&amp;format=card" title="A post by ${body.author.replace(/[&"<>]/g, "")}" width="100%" height="${frame.offsetHeight + 40}" style="border:0;max-width:614px" loading="lazy"></iframe>`;
	$("post-copy").textContent = "Copy";
}

async function run(address) {
	const buttons = document.querySelectorAll(".btn, .try button");
	for (const b of buttons) b.disabled = true;
	for (const id of ["verdict", "result", "post"]) $(id).hidden = true;
	$("previews").hidden = false;
	$("shown-heading").textContent = "Previews";
	$("status").textContent = "Checking...";
	draw(undefined, true);
	try {
		if (POST.test(address)) await showPost(address);
		else {
			const response = await fetch(`/api/check?url=${encodeURIComponent(address)}`);
			const body = await response.json();
			if (!response.ok) throw new Error(body.error);
			show(body);
		}
	} catch (error) {
		draw();
		$("status").textContent = error.message || "The check failed.";
	}
	for (const b of buttons) b.disabled = false;
}

function ask(address) {
	$("url").value = address;
	history.replaceState(null, "", `?url=${encodeURIComponent(address)}`);
	run(address);
}
$("form").addEventListener("submit", (event) => {
	event.preventDefault();
	ask($("url").value.trim());
});
for (const button of document.querySelectorAll("[data-try]")) button.addEventListener("click", () => ask(button.dataset.try));
for (const [button, from] of [["copy", "tags"], ["post-copy", "post-tag"]])
	$(button).addEventListener("click", async () => {
		await navigator.clipboard.writeText($(from).textContent);
		$(button).textContent = "Copied";
	});

const asked = new URLSearchParams(location.search).get("url");
if (asked) ask(asked);
else draw();

// Everything from the checked page goes in with textContent; there is no innerHTML here.
const $ = (id) => document.getElementById(id);
const el = (tag, text, className) => {
	const node = document.createElement(tag);
	if (text) node.textContent = text;
	if (className) node.className = className;
	return node;
};

// The preview image is not loaded by itself: that would send the visitor's browser to whatever site was typed.
// A click loads it, over https only, with no referrer.
function picture(image, unread) {
	const box = $("picture");
	box.className = "";
	box.replaceChildren();
	if (!image) return box.append(el("span", unread ? "Not checked" : "No image"));
	const facts = [
		image.type?.toUpperCase(),
		image.width && `${image.width}x${image.height}`,
		image.bytes && `${Math.round(image.bytes / 1024)} KB`,
	].filter(Boolean);
	box.append(el("span", image.error ? `Image problem: ${image.error}` : facts.join(", ")));
	if (image.error || !image.url?.startsWith("https://")) return;
	const button = el("button", `Load the image from ${new URL(image.url).host}`);
	button.type = "button";
	button.addEventListener("click", () => {
		const img = el("img");
		img.alt = "Preview image of the checked page";
		img.referrerPolicy = "no-referrer";
		img.addEventListener("error", () => {
			box.className = "";
			box.replaceChildren(el("span", "Your browser could not load the image. The site may block other sites from showing it."));
		});
		img.src = image.url;
		box.className = "loaded";
		box.replaceChildren(img);
	});
	box.append(button);
}

function show(report) {
	const { preview } = report;
	$("score").textContent = report.scored ? `Score: ${report.score} / 100` : "Not scored";
	$("status").textContent = report.note ?? report.error ?? "";
	picture(preview.image, !report.scored || report.note);
	$("host").textContent = new URL(report.finalUrl).host;
	$("title").textContent = preview.title ?? (report.scored ? "(no title)" : "(not read)");
	$("description").textContent = preview.description ?? "";
	$("platforms").replaceChildren(
		...report.platforms.map((p) => {
			const item = el("li");
			const label = { ok: "OK", warn: "Could be better", broken: "Broken", unknown: "Not checked" }[p.status];
			item.append(el("strong", `${p.platform}: `), el("span", label, p.status), ` ${p.problems.join(" ")}`);
			return item;
		}),
	);
	const failed = report.scored ? report.checks.filter((c) => c.points < c.max) : [];
	$("fixes-heading").hidden = !failed.length;
	$("fixes").replaceChildren(...failed.map((c) => el("li", `${c.problem} ${c.fix} (+${c.max - c.points})`)));
	$("paste").hidden = !report.tags.length;
	$("tags").textContent = report.tags.join("\n");
	$("copy").textContent = "Copy";
	$("result").hidden = false;
	$("score").focus();
}

async function run(address) {
	const button = $("form").querySelector("button");
	button.disabled = true;
	$("result").hidden = true;
	$("status").textContent = "Checking...";
	try {
		const response = await fetch(`/api/check?url=${encodeURIComponent(address)}`);
		const body = await response.json();
		if (!response.ok) throw new Error(body.error);
		show(body);
	} catch (error) {
		$("status").textContent = error.message || "The check failed.";
	}
	button.disabled = false;
}

$("form").addEventListener("submit", (event) => {
	event.preventDefault();
	const address = $("url").value.trim();
	history.replaceState(null, "", `?url=${encodeURIComponent(address)}`);
	run(address);
});
$("copy").addEventListener("click", async () => {
	await navigator.clipboard.writeText($("tags").textContent);
	$("copy").textContent = "Copied";
});

const asked = new URLSearchParams(location.search).get("url");
if (asked) {
	$("url").value = asked;
	run(asked);
}

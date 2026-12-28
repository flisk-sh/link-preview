// The same link as a post on each network, drawn the way that network draws it. Everything from the checked page goes in as text.
// `d` is what a page gives: { title, desc, site, host, url, large, color, pic }. Without a title there is no card, only the link.
// `d` undefined draws the placeholders.
export const el = (tag, className, ...children) => {
	const node = document.createElement(tag);
	if (className) node.className = className;
	node.append(...children.filter((c) => c !== undefined && c !== ""));
	return node;
};
const SVG = "http://www.w3.org/2000/svg";
export const icon = (name) => {
	const svg = document.createElementNS(SVG, "svg");
	svg.setAttribute("aria-hidden", "true");
	const use = document.createElementNS(SVG, "use");
	use.setAttribute("href", `#i-${name}`);
	svg.append(use);
	return svg;
};

const bar = (width) => {
	const node = el("span", "sk");
	node.style.width = width;
	return node;
};
/** A text of the page, or grey bars where it will be. A text the page does not have takes no room. */
const text = (d, key, className, ...widths) => (d ? (d[key] ? el("p", className, d[key]) : "") : el("p", className, ...widths.map(bar)));
/** The picture, or a grey box where it will be. */
function pic(d, className = "") {
	const box = el("div", `pic ${className}`);
	if (!d?.pic) {
		box.append(icon("picture"));
		return box;
	}
	const img = el("img");
	img.alt = "";
	img.addEventListener("error", () => box.replaceChildren(icon("picture")));
	img.src = d.pic;
	box.append(img);
	return box;
}
/** The picture where an app leaves its place out when there is none. */
const maybePic = (d, className) => (!d || d.pic ? pic(d, className) : "");

const you = () => el("span", "av", icon("person"));
const link = (d) => el("p", "url", d ? d.url : bar("62%"));
/** Icons under a post. New posts have no counts, so none are shown. */
const acts = (...items) => el("div", "acts", ...items.map((i) => (Array.isArray(i) ? el("span", "", icon(i[0]), i[1]) : el("span", "", icon(i)))));
const bare = (d) => d && !d.title;

const X = (d) => {
	const small = () => el("div", "small", pic(d), el("div", "", text(d, "host", "h", "40%"), text(d, "title", "t", "90%"), text(d, "desc", "d", "80%")));
	const big = () => [el("div", "big", pic(d), text(d, "title", "t", "150px")), el("p", "from", d ? `From ${d.host}` : bar("96px"))];
	const card = bare(d) ? [link(d)] : !d || (d.large && d.pic) ? big() : [small()];
	return [you(), el("div", "main", el("p", "", el("b", "", "You"), " ", el("span", "m", "@you · now")), ...card, acts("reply", "repost", "heart", "views", "share"))];
};

const HN = (d) => {
	const row = (n, a, b) => el("li", "", el("span", "", `${n}. ▲`), el("div", "", bar(a), bar(b)));
	const mine = el("li", "", el("span", "", "1. ▲"), el("div", "", d ? el("span", "t", d.title || d.url) : bar("88%"), d ? el("small", "", ` (${d.host})`) : "", el("small", "", "1 point by you 1 minute ago | hide | discuss")));
	return [el("div", "bar", icon("hn"), el("b", "", "Hacker News"), "new | past | comments"), el("ol", "", mine, row(2, "74%", "46%"), row(3, "82%", "40%"))];
};

const Reddit = (d) => [
	el("div", "who", el("span", "av", icon("reddit")), el("div", "", el("b", "", "r/yourcommunity"), el("span", "m", " · now"))),
	el("p", "t", ...(d ? [d.title || d.url] : [bar("94%"), bar("56%")])),
	!d || d.pic ? el("div", "box", pic(d), el("p", "", d ? el("span", "", d.host) : bar("110px"), el("b", "", "Open"))) : el("p", "plain", d.host),
	acts(["up", "Vote"], ["comment", "0"], ["forward", "Share"]),
];

const LinkedIn = (d) => [
	el("div", "who", you(), el("div", "", el("b", "", "You"), el("p", "m", "Your headline"), el("p", "m", "now"))),
	link(d),
	bare(d) ? "" : el("div", "card", maybePic(d), el("div", "", text(d, "title", "t", "95%", "60%"), text(d, "host", "h", "45%"))),
	acts(["like", "Like"], ["comment", "Comment"], ["repost", "Repost"], ["send", "Send"]),
];

const Facebook = (d) => [
	el("div", "who", you(), el("div", "", el("b", "", "You"), el("span", "m", "Just now"))),
	bare(d) ? link(d) : "",
	bare(d) ? "" : el("div", "card", maybePic(d), el("div", "", text(d, "host", "h", "35%"), text(d, "title", "t", "88%"), text(d, "desc", "d", "70%"))),
	acts(["like", "Like"], ["comment", "Comment"], ["forward", "Share"]),
];

const Bluesky = (d) => [
	you(),
	el("div", "main",
		el("p", "", el("b", "", "You"), " ", el("span", "m", "@you.bsky.social · now")),
		bare(d) ? link(d) : el("div", "card", maybePic(d), el("div", "", text(d, "title", "t", "88%"), text(d, "desc", "d", "96%", "64%"), el("p", "h", icon("globe"), d ? d.host : bar("90px")))),
		acts("reply", "repost", "heart", "share")),
];

const Slack = (d) => [
	you(),
	el("div", "main",
		el("p", "", el("b", "", "You"), " ", el("span", "m", "9:41 AM")),
		link(d),
		bare(d) ? "" : el("div", "card",
			el("p", "site", el("i", "", d ? (d.site || d.host)[0] : ""), d ? d.site || d.host : bar("100px")),
			text(d, "title", "t", "84%"), text(d, "desc", "d", "96%", "70%"), maybePic(d))),
];

const Discord = (d) => {
	const card = () => {
		const node = el("div", "card",
			el("div", "", d ? text(d, "site", "site") : el("p", "site", bar("90px")), text(d, "title", "t", "84%"), text(d, "desc", "d", "96%", "70%")),
			maybePic(d, !d || d.large ? "wide" : "thumb"));
		if (d && /^#[\da-f]{6}$/i.test(d.color ?? "")) node.style.borderLeftColor = d.color;
		return node;
	};
	return [you(), el("div", "main", el("p", "", el("b", "", "you"), " ", el("span", "m", "Today at 9:41 AM")), link(d), bare(d) ? "" : card())];
};

const WhatsApp = (d) => [
	el("div", "bubble",
		bare(d) ? "" : el("div", "card", maybePic(d), el("div", "", text(d, "title", "t", "88%"), text(d, "desc", "d", "96%", "60%"), text(d, "host", "h", "45%"))),
		link(d), el("p", "m", "9:41", icon("ticks"))),
];

const IMessage = (d) => [
	el("p", "m", "Today 9:41 AM"),
	bare(d) ? el("p", "only", d.url) : el("div", "card", maybePic(d), el("div", "", text(d, "title", "t", "88%"), text(d, "host", "h", "45%"))),
	el("p", "sent", "Delivered"),
];

/** Id for styles and logo, name as in the report, how to draw it, its logo colour, and what a person should know about it. */
export const NETWORKS = [
	["x", "X", X, ""],
	["hn", "Hacker News", HN, "", "Shows the title only. The person who posts it can write another one."],
	["reddit", "Reddit", Reddit, "#ff4500", "The person who posts it writes the title."],
	["linkedin", "LinkedIn", LinkedIn, "#0a66c2", "The picture is small in a normal post, and large only in a paid one."],
	["facebook", "Facebook", Facebook, "#0866ff"],
	["slack", "Slack", Slack, ""],
	["discord", "Discord", Discord, "#5865f2"],
	["whatsapp", "WhatsApp", WhatsApp, "#1fa855"],
	["imessage", "iMessage", IMessage, "#2fb950"],
	["bluesky", "Bluesky", Bluesky, "#0085ff"],
];

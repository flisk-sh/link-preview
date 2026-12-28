# 0002. The page shows the link as a post on each network

Status: Accepted (2026-12-28, asked for by the owner)

## In short

- The link goes in on the left. On the right it stands as a post on ten networks, each drawn as that network draws it.
- Before a link is there, the same ten posts stand with grey placeholders.
- The picture comes through this service (`GET /api/image?url=<page>`), so the visitor's browser never asks the checked site.

## Context

The page drew one plain card for all apps, and only after a check. The picture needed one more click, because loading it tells the checked site who is looking. The owner asked for placeholders, for previews that look like the real networks, Hacker News and Reddit among them, and for the look of gel.flisk.si.

## Decision

1. `public/previews.js` draws the posts. Texts of the checked page go in as text, never as HTML.
2. A preview shows what that app would show. No title means no card, only the link. A picture that is too heavy for WhatsApp is missing in WhatsApp alone. The report says this for each app in `platforms[].picture`.
3. Hacker News, Reddit and Bluesky are drawn but not scored: we have no published limits to score them by.
4. No invented numbers: a new post has no likes, so none are shown.
5. `/api/image` takes the address of a page, not of a picture, and gives only the picture that page names. At most 5 MB and 120 new ones an hour for each address. The type is read from the bytes, SVG is refused, and `Cross-Origin-Resource-Policy: same-origin` keeps other sites from using it as their picture host.

## Options for the picture

| Option | Why, or why not |
| --- | --- |
| **Through this service** | Shown at once, and the checked site learns nothing about the visitor |
| Straight from the checked site | Sends the visitor's address to any site someone typed |
| After a click, as before | Private, but every preview starts without its most important part |

## Consequences

- Networks change their look. The drawings are ours to keep up, and the page says that they are drawings.
- LinkedIn is drawn with the small picture it [gives normal posts since 2024](https://www.socialmediatoday.com/news/linkedin-updates-link-previews-in-organic-posts-with-smaller-images/717571/).

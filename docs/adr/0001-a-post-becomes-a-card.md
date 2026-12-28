# 0001. A post on X, Bluesky, Hacker News or Reddit becomes a card any Flisk site can show

Status: Accepted (2026-12-28, asked for by the owner). Used by connectors [ADR 0173](https://github.com/flisk-sh/connectors/blob/main/docs/adr/0173-a-post-through-the-link-preview-connector.md) and Grow [ADR 0002](https://github.com/flisk-sh/grow/blob/main/docs/adr/0002-a-pasted-post-is-a-lead.md).

## In short

- `GET /api/post?url=<post>` gives a public post as facts: author, handle, text, date, address, and when the network gives them the profile picture, the check and the counts.
- `GET /api/post?url=<post>&format=card` gives the same post as a small page, made for an iframe.
- This service owns reading a post. Other Flisk sites do not each write their own.

## Context

An article of ours starts with a joke from X, and quoted it as plain text. Grow draws post drafts as X and Bluesky cards, but cannot show a real post. Chat cannot read a link to a post. This service already turns a link into what people see, with a guarded fetch, a cache and a rate limit.

Both networks publish an oEmbed address that needs no key: [X](https://docs.x.com/x-for-websites/oembed-api) and [Bluesky](https://docs.bsky.app/docs/advanced-guides/oembed).

## Decision

1. Read the post through the network's oEmbed. Take the author, the text of the first paragraph and the date. Throw the rest of their HTML away.
2. Draw our own card, laid out like a post in the network's own list: photo on the left, name, check, handle and date on one line, the text under them, then the counts. It loads nothing from anywhere: no script, no font, and the photo is inside the page. A reader of our page is not reported to X.
3. The whole card is one link to the original post.
4. Only `format=card` may stand in a frame on another site. Every other answer still refuses it.
5. A deleted or private post answers 404. An answer is kept for 10 minutes, so a deleted post leaves our cards soon after. A network that does not answer is 502 and is not kept.

6. Bluesky's photo, check and counts come from its [public API](https://docs.bsky.app/docs/api/app-bsky-feed-get-post-thread). When it is silent, the card is drawn without them and a letter stands in for the photo.
7. Hacker News is read through [its API](https://github.com/HackerNews/API) and Reddit through its oEmbed. Each card is laid out like a post on that network.
8. The checker's own page shows the card when a visitor pastes a post, with the code to put it on a page.

Points 6 to 8 were added on 2026-12-28. The first card used oEmbed alone, and the owner said it did not look like a real post, and that every network should have one.

## What the card does not show

- **The photo, check and counts on X.** We tried the address X's own embed reads. It answers us 403, and its robots.txt asks programs to stay away, so we do not use it. X sells this through its paid API. A number we do not have is left out, never shown as 0.
- **Votes and text on Reddit.** Its oEmbed gives the title, the author and the subreddit.
- **LinkedIn, Instagram, Facebook and Threads.** Not read: we have not found an open address without an account.
- **Pictures, video, polls and quoted posts.** Only the text. The link leads to the rest.

## Options

| Option | Why, or why not |
| --- | --- |
| **oEmbed and our own card** | Documented, no key, the same for both networks |
| X's own embed script | Looks exact, but loads X's script and cookies on our pages |
| The address X's embeds use inside | Has the photo and the counts, but refuses us (403) and forbids programs in robots.txt |
| X's paid API | A key and a bill for one quote |
| A screenshot | Exact, but it is one picture made by hand. Fine for a single article, no use to Grow or chat |

## Consequences

- If X closes or changes its oEmbed, cards of X posts stop with a 502. Text already saved by another site stays there.
- Calls from Connectors and Grow come through a service binding with no client address, so they share one allowance of 60 uncached posts an hour per isolate. New posts also count in the 5,000 new checks a day for everybody.

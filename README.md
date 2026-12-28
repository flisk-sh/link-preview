# Link Preview Check

Why does a shared link look broken on Slack, X, LinkedIn, Facebook, WhatsApp, Discord or iMessage? One tool,
`check_link_preview(url)`, reads the page's `<head>` and the first bytes of its `og:image`, and answers with the
preview fields, a 0-100 score, the problems per app and the meta tags to paste. No account, key or AI model.

Live at https://link-preview.flisk.si.

## What to ask

- "Why does the link to example.com/pricing have no image in Slack?"
- "Check the link preview of https://github.com before I post it on LinkedIn."
- "I changed the Open Graph tags. Check again." (the tool takes `fresh: true`)

## Connect

<a href="https://mcps.flisk.si/#link-preview"><img width="380" height="200" src="https://mcps.flisk.si/card/link-preview.svg" alt="Link Preview Check MCP server"></a>

Remote MCP server, Streamable HTTP, no authentication: `https://link-preview.flisk.si/mcp`

- Claude Code: `claude mcp add --transport http link-preview https://link-preview.flisk.si/mcp`
- Claude Code plugin (tool and a short skill): `claude plugin marketplace add flisk-sh/link-preview`, then `claude plugin install link-preview@flisk-link-preview`.
- claude.ai: Settings, Connectors, Add custom connector, paste the address.

JSON API: `GET /api/check?url=example.com` (add `&fresh=1` to skip the cache).
Every call and answer: `/openapi.json` (`public/openapi.json`). Everybody together may start 5,000 new checks a day.

The picture a page names, for the previews on our own page: `GET /api/image?url=example.com`. Other sites cannot show it from here.

A post on X, Bluesky, Hacker News or Reddit as facts: `GET /api/post?url=https://x.com/jack/status/20`. Add `&format=card` for a small page to
put in an iframe ([why](docs/adr/0001-a-post-becomes-a-card.md)).

`GET /api/count` answers `{"made": N}`: the number of MCP tool calls so far, read by GEL's endowment check.

## Score

| Check | Points |
|---|---|
| `og:image` is set | 20 |
| The image loads and is a known format | 15 |
| `og:title` | 12 |
| Image is about 1200x630 | 10 |
| `og:description` | 8 |
| Image address is absolute https | 8 |
| `twitter:card` is `summary_large_image` | 8 |
| Image is PNG, JPEG, GIF or WebP | 7 |
| Image is under 600 KB | 6 |
| `og:url` | 3 |
| `og:site_name` | 3 |

Some checks give part of the points (for example `<title>` without `og:title`). With no image, or one that does
not load, the image checks that depend on it are listed as one miss worth their sum. A page that cannot be read scores 0.

When the checker itself is kept out (HTTP 401, 403, 429 or 5xx, or no answer), the result says "not scored"
(`scored: false`) and the apps show `unknown`. Unread image dimensions or an unstated image size give half the points
and `unknown`, not a pass or a fail.

## Limits

- Page: at most 1 MB, stops where the body begins, 6 s, 4 redirects.
- Image: at most 256 KB, 5 s, 4 redirects. A JPEG with more metadata than that has unknown dimensions.
- Public hosts on ports 80 and 443 only.
- 60 uncached checks per client per hour (600 for Anthropic's shared outbound addresses), 8 at once. Counted in the
  memory of one Worker isolate, so it slows abuse down and is not a hard quota.
- Results are cached for 10 minutes. The Cache API keeps nothing on `workers.dev`; it needs the custom domain.
- Cloudflare free plan: 100,000 requests a day shared by the account, 10 ms CPU per request.

## What it cannot tell

- What an app actually shows: apps cache old previews and change their rules. The size and dimension limits used here
  are published or commonly observed figures, not a guarantee.
- What a site serves to a particular app: the check identifies itself as `LinkPreviewCheck` and does not imitate
  Slackbot or others. A site may block it and let them in, or the reverse.
- Tags added by JavaScript, tags placed in `<body>`, pages behind a login.
- Whether the picture looks good, or the whole image file is intact: only its first bytes are read.

## Privacy

The web page shows the checked site's image through this service (`/api/image`,
[why](docs/adr/0002-the-page-shows-the-link-as-a-post-on-each-network.md)), so checking a link does not send your browser to that site.
For a post, this service asks the
network itself; the card loads nothing, so its reader's browser asks it nothing. MCP tool calls are counted: a tool name and a total, nothing about the call, kept in a Durable Object.
Cached reports, rate limit counts, that count and logs are described in full at
https://link-preview.flisk.si/privacy (`public/privacy.html`; change it when the code changes what it keeps or sends).

## Develop

```sh
bun install
bun test
bun run typecheck
bun run dev      # http://localhost:8791 (needs Node: wrangler dev cannot forward requests under Bun)
bun run build    # wrangler deploy --dry-run
```

## Layout (also the template for sibling tools)

- `src/core/`: reusable, knows nothing about link previews. `mcp.ts` (protocol), `http.ts` (routes, headers),
  `counter.ts` (tool call count),
  `net.ts` (SSRF-safe fetch with size and time limits), `guard.ts` and `checker.ts` (rate limit, cache), `text.ts`
  (third-party text in results).
- `src/product/`: the tool.
- `public/`: static page. `previews.js` draws the link as a post on each network. `shell.css` and `_headers` are reusable.

MIT licence.

# Webscope

English · [简体中文](README.zh-CN.md)

Webscope adds web search and tools for reading public HTTP(S) pages in DeepSeek Harness.

| Tool | Result |
| --- | --- |
| `webscope_search` | Merges results from 1–10 `queries` into a list of sources and, when available, a summary. |
| `webscope_fetch` | Returns the main content as `markdown` by default. Choose `html`, `rawHtml`, or `links` with `format`. `fullPage: true` requests navigation, headers and footers. `links` always reads the full page and returns a string array. Firecrawl reports the final URL and HTTP status. Remote APIs may omit the page’s HTTP status. |
| `webscope_crawl` | Markdown from pages under a starting URL, up to five per call. Start with `url` and an optional total `limit` (1–100, default 10). To continue, pass only `cursor`, using the previous batch’s `nextCursor`. |
| `webscope_map` | URLs discovered in the starting page’s HTML and the site’s sitemaps. Pass `search` to filter URLs by a case-insensitive substring. Results stay on the final starting page’s origin. |

Set crawl controls on the first call. The starting page has depth 0. `maxDepth` limits the number of links followed from it. Set `entireDomain` to follow other paths on the same origin. `include` and `exclude` take arrays of RE2 patterns matched against the path of each discovered URL. Any inclusion pattern can match, and exclusions win. The starting URL serves as the entry point. A crawl keeps its queue and settings in the current session and checks robots.txt. Stop after any batch or follow the cursor until it returns `null`. Idle cursors expire after 30 minutes. Reloading the plugin clears them.

Map reads the starting page and sitemaps without launching a browser. It checks the public destination on each connection, including redirects and sitemap requests. Discovery reads up to 12 sitemaps and returns up to 500 URLs or 60,000 characters. A partial result is marked `truncated`.

The bundle ships Firecrawl Local for Windows x64 and requires DSH 0.3.0-rc.1 or later. Firecrawl Local reads public HTTP(S) pages from the DSH host with Firecrawl Cloud fallback disabled. Webscope returns up to 60,000 UTF-16 code units of Markdown per page and 120,000 per crawl batch.

## Webscope settings

Open Webscope in DSH’s plugin manager to choose backends for search and fetch independently. The built-in `web_search` and `web_fetch` are disabled by default. Each has a switch under **Local fetching and built-in tools**.

| Backend | Behavior |
| --- | --- |
| Auto | Default for search and fetch. Search tries the selected API, then DeepSeek. Markdown fetch tries Firecrawl Local, then the selected API, then DeepSeek. If Chromium still sees a page waiting for JavaScript and both remote attempts fail, Webscope returns any available local Markdown as incomplete. Otherwise it reports the failures when every attempt fails. |
| Follow selected API | Uses the calling session’s model route with supported Responses, Anthropic Messages, or DeepSeek web APIs. The model and endpoint must support the requested operation. |
| Firecrawl Local | Fetches pages with the local Firecrawl binary. It handles `html`, `rawHtml`, `links`, and `fullPage: true` under every fetch setting. |
| DeepSeek API | Uses each capability’s own DSH web API configuration, including its endpoint and account or key rules. Enter a key for search or fetch to send that capability’s requests to the official endpoint with that key. |
| Custom API | Choose Responses, Anthropic Messages, or DeepSeek-compatible Search/Fetch JSON. Enter the complete POST URL and that endpoint’s key. Responses and Messages requests use the calling session’s model ID. |

**Follow selected API** uses the selected DeepSeek account or API key only at the official DeepSeek origin. It does not switch between them. For pi-ai, Webscope uses the configured key reference or the provider’s saved API key. **Auto** can still fall back to the separately configured DeepSeek web backend.

Responses sends all distinct queries in one request. The model may perform multiple hosted searches. Messages and DeepSeek send one request per distinct query, including DeepSeek fallback. The `webscope` Host log records remote attempts, timing and failure categories without query text or credentials.

Remote fetch handles Markdown main content. Responses fetch requires a completed `open_page` action for the URL and labels the model’s returned text as model-assisted Markdown. Webscope stores keys in DSH’s credential store. A custom key belongs to the exact configured POST address for that tool.

Under **Local fetching and built-in tools**, Firecrawl’s **Auto** browser mode starts with the server response and can use Chromium on pages that need rendering. **Always use browser** requires Chromium. **Never use browser** reads the server response. Leave the browser path blank for automatic discovery, or enter the absolute path to a Chromium `.exe` on the DSH host.

If the rendered page still shows signs that JavaScript content is pending, Firecrawl waits for it within the scrape timeout. The `webscope` Host log records the engine and elapsed time for each successful local scrape response.

## Proxy detection

Webscope checks the DSH host’s proxy environment variables (`HTTPS_PROXY`, `HTTP_PROXY`, then `ALL_PROXY`) and, if none provides a supported address, the current Windows user’s enabled static proxy. No Webscope setting is needed. The proxy must be an unauthenticated HTTP CONNECT endpoint on `127.0.0.1` or `[::1]` with an explicit port. PAC scripts, browser-only proxy extensions, and SOCKS-only endpoints are not used.

Firecrawl Local fetches, crawl, and map use the detected route, including Chromium and robots.txt requests. If no supported proxy is detected, Webscope connects directly. If the detected proxy fails, Webscope does not retry directly. DNS stays on the DSH host, and private destinations remain blocked.

## Package a local build

The staged binary uses [Firecrawl Local 0.1.1 at `f9f78be`](https://github.com/firecrawl/firecrawl/tree/f9f78beab42ab2d645514b072b978137822a5146/apps/local) with the Webscope [proxy](scripts/firecrawl-proxy.patch) and [rendering](scripts/firecrawl-rendering.patch) patches. It was built with Rust 1.100.0 for `x86_64-pc-windows-msvc`. With the MSVC toolchain active, run this from the root of a clean checkout of that Firecrawl commit.

```powershell
git apply 'C:\path\to\dsh-webscope\scripts\firecrawl-proxy.patch'
git apply 'C:\path\to\dsh-webscope\scripts\firecrawl-rendering.patch'
Set-Location apps/local
$env:CARGO_PROFILE_RELEASE_LTO = 'false'
$env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
cargo build --release --locked --bin firecrawl-local
```

From the Webscope repository, stage the previously built executable, run the tests and create the tarball.

```powershell
npm run stage:firecrawl -- 'C:\path\to\firecrawl-local.exe'
npm test
npm pack
```

Staging and packing check the executable against the SHA-256 pinned in the source checkout’s `scripts/firecrawl.mjs`. Builds with different toolchains or paths can have different hashes. When changing the native build, review its provenance, re-run the fetch and private-address checks, and update the pin before packing. The tarball carries the executable and a provenance record, so installation does not require Rust or a Firecrawl account. In the DSH plugin manager, install the tarball using its absolute local path.

The source checkout’s `INDEX.md` describes the source layout. Webscope is licensed under [AGPL-3.0-only](LICENSE).

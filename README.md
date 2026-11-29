# Webscope

English · [简体中文](README.zh-CN.md)

Give Webscope a public HTTP(S) URL. Pick the tool by what you need back.

| Tool | Result |
| --- | --- |
| `webscope_fetch` | Main content as `markdown` by default. Choose `html`, `rawHtml`, or `links` with `format`. The result includes the final URL and HTTP status. `fullPage: true` requests navigation, headers and footers. `links` always requests the full page and returns a string array. |
| `webscope_crawl` | Markdown from pages under a starting URL, up to five per call. Start with `url` and an optional total `limit` (1–100, default 10). To continue, pass only `cursor`, using the previous batch’s `nextCursor`. |
| `webscope_map` | URLs discovered in the starting page’s HTML and the site’s sitemaps. Pass `search` to filter URLs by a case-insensitive substring. Results stay on the final starting page’s origin. |

Set crawl controls on the first call. The starting page has depth 0. `maxDepth` limits the number of links followed from it. Set `entireDomain` to follow other paths on the same origin. `include` and `exclude` take arrays of RE2 patterns matched against the path of each discovered URL. Any inclusion pattern can match, and exclusions win. The starting URL serves as the entry point. A crawl keeps its queue and settings in the current session and checks robots.txt. Stop after any batch or follow the cursor until it returns `null`. Idle cursors expire after 30 minutes. Reloading the plugin clears them.

Map reads the starting page and sitemaps without launching a browser. It checks the public destination on each connection, including redirects and sitemap requests. Discovery reads up to 12 sitemaps and returns up to 500 URLs or 60,000 characters. A partial result is marked `truncated`.

Use DSH’s built-in `web_search` for a web-wide query.

The bundle ships Firecrawl Local for Windows x64 and requires DSH 0.2.2-rc.5 or a later compatible 0.2.x release. Fetches run on the DSH host with Firecrawl Cloud fallback disabled and are limited to public HTTP(S) pages. Webscope returns up to 60,000 UTF-16 code units of Markdown per page and 120,000 per crawl batch.

## Webscope settings

Open Webscope in DSH’s plugin manager. **Disable built-in web_fetch** is on by default. Turn it off and save to allow DSH’s built-in fetch tool wherever it is available.

**Auto** starts without a browser and can use Chromium on pages that need it. **Always use browser** requires local browser rendering for each fetch. **Never use browser** only fetches the server response.

Leave the browser executable path blank to let Firecrawl find an installed Chromium browser. To choose a browser, enter its absolute `.exe` path on the DSH host. The path is ignored in Never mode.

## Proxy detection

Webscope checks the DSH host’s proxy environment variables (`HTTPS_PROXY`, `HTTP_PROXY`, then `ALL_PROXY`) and, if none provides a supported address, the current Windows user’s enabled static proxy. No Webscope setting is needed. The proxy must be an unauthenticated HTTP CONNECT endpoint on `127.0.0.1` or `[::1]` with an explicit port. PAC scripts, browser-only proxy extensions, and SOCKS-only endpoints are not used.

Fetch, crawl, and map use the detected route, including Chromium and robots.txt requests. If no supported proxy is detected, Webscope connects directly. If the detected proxy fails, Webscope does not retry directly. DNS stays on the DSH host, and private destinations remain blocked.

## Package a local build

The staged binary uses [Firecrawl Local 0.1.1 at `cb8e1c0`](https://github.com/firecrawl/firecrawl/tree/cb8e1c09106eaa600dafad67806fbde5e0a708a8/apps/local) with the [Webscope proxy patch](scripts/firecrawl-proxy.patch). It was built with Rust 1.100.0 for `x86_64-pc-windows-msvc`. With the MSVC toolchain active, run this from the root of a clean checkout of that Firecrawl commit.

```powershell
git apply 'C:\path\to\dsh-webscope\scripts\firecrawl-proxy.patch'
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

# Webscope source index

- [English README](README.md) and [简体中文 README](README.zh-CN.md) cover tool behavior, prerequisites, and local packaging.
- [package.json](package.json) and [cordis.patch.yml](cordis.patch.yml) define the bundle and its Host and Client entries.
- [src/index.js](src/index.js) declares the Host Config, service dependencies, and model-facing text.
- [client.js](client.js) renders and saves Webscope settings in the bundle detail page.
- [Settings preview](design/browser-settings.html) shows the configuration page and its save interaction.
- [src/plugin.js](src/plugin.js) registers fetch, crawl, map and their shared prompt, and formats results for DSH.
- [src/proxy.js](src/proxy.js) selects a local proxy from the Host environment or Windows settings. [Detection tests](test/proxy.test.js) cover source precedence and unsupported configurations.
- [src/original-fetch.js](src/original-fetch.js) applies and releases the built-in `web_fetch` restriction.
- [src/firecrawl.js](src/firecrawl.js) runs guarded native scrapes and validates all four fetch formats. [Format tests](test/firecrawl-formats.test.js) cover extraction flags and structured results.
- [src/crawl.js](src/crawl.js) owns the crawl queue, robots rules, batch limits and session-bound cursors. [Crawl tests](test/crawl.test.js) exercise continuation and cancellation.
- [src/map.js](src/map.js) discovers URLs from the starting page and sitemaps. [src/public-http.js](src/public-http.js) guards HTTP connections for discovery and robots requests. [Map tests](test/map.test.js) cover discovery and network boundaries.
- [scripts/firecrawl.mjs](scripts/firecrawl.mjs) verifies the staged Windows binary and its provenance. [Firecrawl proxy patch](scripts/firecrawl-proxy.patch) adds guarded HTTP CONNECT support to the pinned upstream source.
- [test/webscope.test.js](test/webscope.test.js) exercises scrape error handling, cancellation, registration, and output.
- [English metadata](locale/en.json), [Chinese metadata](locale/zh.json), and the [icon](assets/icon.svg) are displayed by DSH.

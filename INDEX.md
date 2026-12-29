# Webscope source index

- [English README](README.md) and [简体中文 README](README.zh-CN.md) cover tool behavior, prerequisites, and local packaging.
- [package.json](package.json) and [cordis.patch.yml](cordis.patch.yml) define the bundle and its Host and Client entries.
- [src/index.js](src/index.js) declares the Host Config, service dependencies, and model-facing text.
- [client.js](client.js) renders and saves Webscope settings in the bundle detail page. [Client settings tests](test/client-settings.test.js) check recovery when DSH’s settings snapshot is missing the Webscope entry.
- [Settings preview](design/browser-settings.html) shows the configuration page and its save interaction.
- [src/plugin.js](src/plugin.js) registers the four tools and their shared prompt. [src/search.js](src/search.js) merges search results and formats them for DSH.
- [src/web-backends.js](src/web-backends.js) chooses a backend and applies fallback order. [src/selected-api.js](src/selected-api.js) resolves the calling session’s model route. [src/web-api.js](src/web-api.js) handles remote requests, and [src/deepseek.js](src/deepseek.js) reuses DSH’s DeepSeek Search and Fetch providers.
- [src/proxy.js](src/proxy.js) selects a local proxy from the Host environment or Windows settings. [Detection tests](test/proxy.test.js) cover source precedence and unsupported configurations.
- [src/original-fetch.js](src/original-fetch.js) applies and releases restrictions on the two built-in web tools.
- [src/firecrawl.js](src/firecrawl.js) runs guarded native scrapes and validates all four fetch formats. [Format tests](test/firecrawl-formats.test.js) cover extraction flags and structured results.
- [src/crawl.js](src/crawl.js) owns the crawl queue, robots rules, batch limits and session-bound cursors. [Crawl tests](test/crawl.test.js) exercise continuation and cancellation.
- [src/map.js](src/map.js) discovers URLs from the starting page and sitemaps. [src/public-http.js](src/public-http.js) guards HTTP connections for discovery and robots requests. [Map tests](test/map.test.js) cover discovery and network boundaries.
- [scripts/firecrawl.mjs](scripts/firecrawl.mjs) verifies the staged Windows binary and its provenance. Apply the [Firecrawl proxy patch](scripts/firecrawl-proxy.patch) for guarded HTTP CONNECT, then the [rendering patch](scripts/firecrawl-rendering.patch) for delayed JavaScript content.
- [test/webscope.test.js](test/webscope.test.js) exercises scraping, cancellation, and tool registration. [test/web-backends.test.js](test/web-backends.test.js) covers API requests, exact-URL proof, fallback, and search result merging.
- Run `npm test` from a DSH shell for [DeepSeek authorization](test/selected-deepseek.test.js) and [saved pi-ai keys](test/selected-pi.test.js). The [host test runner](scripts/test-host.mjs) uses installed modules with synthetic credentials and intercepted HTTP. These tests skip outside DSH.
- [English metadata](locale/en.json), [Chinese metadata](locale/zh.json), and the [icon](assets/icon.svg) are displayed by DSH.

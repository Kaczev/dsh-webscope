# Webscope source index

- [README.md](README.md) covers tool behavior, prerequisites, and local packaging.
- [package.json](package.json) and [cordis.patch.yml](cordis.patch.yml) define the bundle and its Host and Client entries.
- [src/index.js](src/index.js) declares the Host Config, service dependencies, and model-facing text.
- [client.js](client.js) renders and saves Webscope settings in the bundle detail page.
- [Settings preview](design/browser-settings.html) shows the configuration page and its save interaction.
- [src/plugin.js](src/plugin.js) registers the tool and prompt section and formats results for DSH.
- [src/original-fetch.js](src/original-fetch.js) applies and releases the built-in `web_fetch` restriction.
- [src/firecrawl.js](src/firecrawl.js) validates URLs, runs the bundled scraper, and checks its output.
- [scripts/firecrawl.mjs](scripts/firecrawl.mjs) stages and verifies the pinned native binary.
- [test/webscope.test.js](test/webscope.test.js) exercises scrape error handling, cancellation, registration, and output.
- [English metadata](locale/en.json), [Chinese metadata](locale/zh.json), and the [icon](assets/icon.svg) are displayed by DSH.

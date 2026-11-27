# Webscope source index

- [README.md](README.md) covers tool behavior, prerequisites, and local packaging.
- [package.json](package.json) and [cordis.patch.yml](cordis.patch.yml) define the bundle and its Host plugin entry.
- [src/index.js](src/index.js) declares service dependencies and supplies model-facing tool and prompt text.
- [src/plugin.js](src/plugin.js) registers the tool and prompt section and formats results for DSH.
- [src/firecrawl.js](src/firecrawl.js) validates URLs, runs the bundled scraper, and checks its output.
- [scripts/firecrawl.mjs](scripts/firecrawl.mjs) stages and verifies the pinned native binary.
- [test/webscope.test.js](test/webscope.test.js) exercises scrape error handling, cancellation, registration, and output.
- [English metadata](locale/en.json), [Chinese metadata](locale/zh.json), and the [icon](assets/icon.svg) are displayed by DSH.

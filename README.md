# Webscope

`dsh-webscope` adds `webscope_fetch` to DeepSeek Harness. Give it a public HTTP(S) URL and it returns the main content as Markdown, with the final URL and HTTP status. Use DSH’s built-in `web_search` to find URLs.

The bundle ships Firecrawl Local for Windows x64 and requires DSH 0.2.2-rc.5 or a later compatible 0.2.x release. Fetches run directly on the DSH host with Firecrawl Cloud fallback disabled. Firecrawl checks the initial target, DNS answers and redirects for private addresses. Webscope fetches the server response without running JavaScript, so pages that render in a browser may have incomplete results. The Markdown body is capped at 60,000 UTF-16 code units.

## Package a local build

The staged binary comes from [Firecrawl Local 0.1.1 at `cb8e1c0`](https://github.com/firecrawl/firecrawl/tree/cb8e1c09106eaa600dafad67806fbde5e0a708a8/apps/local). That source tree and its lockfile document the corresponding source and dependencies. The current binary was built with Rust 1.100.0 for `x86_64-pc-windows-msvc`. Run these commands in that checkout’s `apps/local` directory with the MSVC toolchain active.

```powershell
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

# Webscope

[English](README.md) · 简体中文

Webscope 是 DeepSeek Harness 的公开网页读取插件。已有网址时，用它读取一页正文、沿站内链接读取多页，或从站点地图找页面。如果还不知道网址，要在全网上搜索，请用 DSH 内置的 `web_search`。

插件包内附 Windows x64 版 Firecrawl Local，需要 DSH `0.2.2-rc.5` 或更新的兼容 `0.2.x` 版本。网页请求在 DSH 主机上执行，仅支持公开 HTTP(S) 地址，不会回退到 Firecrawl Cloud。

## 选择工具

| 工具 | 适合做什么 |
| --- | --- |
| `webscope_fetch` | 读一页。`format` 默认为 `markdown`，也可选 `html`、`rawHtml` 或 `links`。结果包含最终 URL 和 HTTP 状态码。`fullPage: true` 会请求保留导航、页眉和页脚；`links` 始终读取整页链接，并返回字符串数组。 |
| `webscope_crawl` | 从一个网址出发，沿链接读取多页的 Markdown。首次传 `url`，可用 `limit` 设置总页数（1–100，默认 10）；每次最多返回 5 页。下一批只传上次返回的 `nextCursor`，作为 `cursor`。 |
| `webscope_map` | 从起始页面和站点地图收集网址，不启动浏览器。可用 `search` 按不区分大小写的子字符串筛选。结果只包含与起始页面重定向后同源的网址。 |

### 多页读取的范围

范围在首次调用 `webscope_crawl` 时设定。起始页深度为 `0`，`maxDepth` 限制从起始页最多跟进几层链接。要跟进同源的其他路径，可设 `entireDomain: true`。`include` 和 `exclude` 接受 RE2 正则表达式数组，用来匹配发现的网址路径：命中任一包含规则即可纳入范围，但排除规则优先。起始 URL 本身作为入口。

爬取会检查 `robots.txt`，队列和设置保留在当前会话。拿到所需页面后可以随时停止；若要读完，续读到 `nextCursor` 为 `null`。游标闲置 30 分钟后过期，重载插件也会清空游标。Markdown 按 UTF-16 代码单元计，每页最多 60,000 个，每批最多 120,000 个。

`webscope_map` 最多读取 12 份站点地图，最多返回 500 个网址或 60,000 个字符。结果不完整时会标记 `truncated`。每次连接都会检查目标是否为公开地址，包括重定向和站点地图请求。

## 插件设置

在 DSH 插件管理器里打开 Webscope。默认启用 **禁用内置 `web_fetch`**；关闭并保存后，原本可使用内置工具的地方就能继续使用它。

| 浏览器模式 | 行为 |
| --- | --- |
| 自动 | 先不启动浏览器；页面需要时再用 Chromium。 |
| 始终使用浏览器 | 每次都在本机使用浏览器渲染。 |
| 从不使用浏览器 | 只读取服务器响应。 |

浏览器路径可留空，由 Firecrawl 查找已安装的 Chromium 浏览器。要指定浏览器，请填写 DSH 主机上的 `.exe` 绝对路径。「从不使用浏览器」模式会忽略此路径。

## 代理

无需在插件里设置代理。Webscope 按 `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY` 的顺序查找 DSH 主机上的代理；没有找到受支持的地址时，再读取当前 Windows 用户已启用的静态代理。只支持监听在 `127.0.0.1` 或 `[::1]`、显式指定端口且无需认证的 HTTP CONNECT 代理。不使用 PAC、仅在浏览器内生效的代理扩展或纯 SOCKS 端点。

读取、爬取和站点地图发现都走同一条代理路线，Chromium 和 `robots.txt` 请求也一样。没有找到受支持的代理时才直连；已检测到的代理连接失败时不会改走直连。DNS 解析仍在 DSH 主机上完成，私有地址依然会被拦截。

## 安装与本地打包

已有 `.tgz` 包时，在 DSH 插件管理器里用它的绝对路径安装。包里已有可执行文件和构建来源记录，安装不需要 Rust 或 Firecrawl 账号。

若要从头重建包内的二进制文件，先检出 [Firecrawl Local 0.1.1 对应的 `cb8e1c0` 提交](https://github.com/firecrawl/firecrawl/tree/cb8e1c09106eaa600dafad67806fbde5e0a708a8/apps/local)。包内版本使用 Rust 1.100.0，目标为 `x86_64-pc-windows-msvc`。启用 MSVC 工具链后，在干净的 Firecrawl 仓库根目录运行：

```powershell
 git apply 'C:\path\to\dsh-webscope\scripts\firecrawl-proxy.patch'
 Set-Location apps/local
 $env:CARGO_PROFILE_RELEASE_LTO = 'false'
 $env:CARGO_PROFILE_RELEASE_CODEGEN_UNITS = '16'
 cargo build --release --locked --bin firecrawl-local
```

回到 Webscope 仓库，将编译出的可执行文件放入待打包目录，然后测试和打包：

```powershell
 npm run stage:firecrawl -- 'C:\path\to\firecrawl-local.exe'
 npm test
 npm pack
```

`stage:firecrawl` 和 `npm pack` 都会对照 [构建脚本](scripts/firecrawl.mjs) 中固定的 SHA-256 校验可执行文件。工具链或构建路径不同时，哈希可能变化。更新二进制文件时，先核对构建来源，重跑网页读取和私有地址拦截测试，再更新固定的哈希并打包。代理补丁见 [firecrawl-proxy.patch](scripts/firecrawl-proxy.patch)。

项目采用 [AGPL-3.0-only](LICENSE) 许可证。

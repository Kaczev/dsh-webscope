# Webscope

[English](README.md) · 简体中文

Webscope 为 DeepSeek Harness 提供联网搜索、网页读取、站内爬取和网址发现。

插件包内附 Windows x64 版 Firecrawl Local，需要 DSH `0.3.0-rc.1` 或更高版本。Firecrawl Local 在 DSH 主机上访问公开 HTTP(S) 页面，Firecrawl Cloud 回退已关闭。

## 选择工具

| 工具 | 适合做什么 |
| --- | --- |
| `webscope_search` | 接收 1–10 条 `queries`，合并返回来源列表和可用的搜索摘要。 |
| `webscope_fetch` | 读一页。`format` 默认为 `markdown`，也可选 `html`、`rawHtml` 或 `links`。`fullPage: true` 会请求保留导航、页眉和页脚。`links` 始终返回整页链接的字符串数组。Firecrawl 会报告最终 URL 和 HTTP 状态码，远程 API 可能不提供页面状态码。 |
| `webscope_crawl` | 从一个网址出发，沿链接读取多页的 Markdown。首次传 `url`，可用 `limit` 设置总页数（1–100，默认 10）；每次最多返回 5 页。下一批只传上次返回的 `nextCursor`，作为 `cursor`。 |
| `webscope_map` | 从起始页面和站点地图收集网址，不启动浏览器。可用 `search` 按不区分大小写的子字符串筛选。结果只包含与起始页面重定向后同源的网址。 |

### 多页读取的范围

范围在首次调用 `webscope_crawl` 时设定。起始页深度为 `0`，`maxDepth` 限制从起始页最多跟进几层链接。要跟进同源的其他路径，可设 `entireDomain: true`。`include` 和 `exclude` 接受 RE2 正则表达式数组，用来匹配发现的网址路径：命中任一包含规则即可纳入范围，但排除规则优先。起始 URL 本身作为入口。

爬取会检查 `robots.txt`，队列和设置保留在当前会话。拿到所需页面后可以随时停止；若要读完，续读到 `nextCursor` 为 `null`。游标闲置 30 分钟后过期，重载插件也会清空游标。Markdown 按 UTF-16 代码单元计，每页最多 60,000 个，每批最多 120,000 个。

`webscope_map` 最多读取 12 份站点地图，最多返回 500 个网址或 60,000 个字符。结果不完整时会标记 `truncated`。每次连接都会检查目标是否为公开地址，包括重定向和站点地图请求。

## 插件设置

在 DSH 插件管理器里打开 Webscope，分别选择搜索和抓取后端。内置 `web_search` 和 `web_fetch` 默认禁用，可在「本机抓取与原版工具」中单独恢复。

| 后端 | 行为 |
| --- | --- |
| 自动选择 | 搜索和抓取的默认项。搜索依次尝试所选 API、DeepSeek API。Markdown 抓取依次尝试 Firecrawl Local、所选 API、DeepSeek API。如果 Chromium 等待后页面仍缺少 JavaScript 正文，且两次远程尝试都失败，Webscope 会返回可用的本机 Markdown，并标记为不完整。没有可返回的内容时会报告各次错误。 |
| 跟随所选 API | 沿用发起调用的会话的模型路由，支持 Responses、Anthropic Messages 和 DeepSeek 网页 API。端点和模型须支持所请求的工具。 |
| Firecrawl Local | 使用本机 Firecrawl 抓取网页。`html`、`rawHtml`、`links` 和 `fullPage: true` 始终走 Firecrawl Local。 |
| DeepSeek API | API Key 留空时，沿用 DSH 内置 DeepSeek 网页 API 对应能力的地址及账号或密钥设置。为某个工具填入 Key 后，该工具使用此 Key 调用 DeepSeek 官方地址。 |
| 自定义 API | 选择 Responses、Anthropic Messages 或兼容 DeepSeek Search/Fetch 的 JSON 协议，填写完整 POST 地址和对应的 Key。Responses 和 Messages 沿用发起调用的会话的模型 ID。 |

**跟随所选 API** 只向 DeepSeek 官方地址发送所选模型对应的账号凭据或 API Key，不在两者之间切换。使用 pi-ai 时，Webscope 读取配置指定的密钥或提供商已保存的 API Key。**自动选择** 模式仍可回退到单独配置的 DeepSeek 网页后端。

Responses 将同一批去重后的查询合并为一次请求，模型内部仍可执行多次搜索。Messages 和 DeepSeek 逐条请求，回退到 DeepSeek 时也是如此。`webscope` 主机日志记录远程请求的后端、耗时和失败类别，不记录查询正文或密钥。

远程 API 读取 Markdown 正文。Responses 抓取要求 API 确认对指定网址完成 `open_page`，并将模型返回的文本标记为模型辅助 Markdown。密钥保存在 DSH 的凭据存储中。每个自定义密钥只用于该工具配置的完整 POST 地址。

「本机抓取与原版工具」里可配置 Firecrawl 的浏览器模式。自动模式先读取服务器响应，页面需要渲染时再用 Chromium。也可设为始终使用浏览器或只读取服务器响应。浏览器路径留空时自动查找，指定浏览器时填写 DSH 主机上 Chromium `.exe` 的绝对路径。

如果渲染后的页面仍有迹象表明 JavaScript 正文尚未加载，Firecrawl 会在抓取超时范围内继续等待。收到本机抓取响应后，`webscope` 会在 Host 日志里记录抓取引擎和耗时。

## 代理

无需在插件里设置代理。Webscope 按 `HTTPS_PROXY`、`HTTP_PROXY`、`ALL_PROXY` 的顺序查找 DSH 主机上的代理；没有找到受支持的地址时，再读取当前 Windows 用户已启用的静态代理。只支持监听在 `127.0.0.1` 或 `[::1]`、显式指定端口且无需认证的 HTTP CONNECT 代理。不使用 PAC、仅在浏览器内生效的代理扩展或纯 SOCKS 端点。

Firecrawl Local 抓取、爬取和站点地图发现都走同一条代理路线，Chromium 和 `robots.txt` 请求也一样。没有找到受支持的代理时才直连；已检测到的代理连接失败时不会改走直连。DNS 解析仍在 DSH 主机上完成，私有地址依然会被拦截。

## 安装与本地打包

已有 `.tgz` 包时，在 DSH 插件管理器里用它的绝对路径安装。包里已有可执行文件和构建来源记录，安装不需要 Rust 或 Firecrawl 账号。

若要从头重建包内的二进制文件，先检出 [Firecrawl Local 0.1.1 对应的 `f9f78be` 提交](https://github.com/firecrawl/firecrawl/tree/f9f78beab42ab2d645514b072b978137822a5146/apps/local)。包内版本使用 Rust 1.100.0，目标为 `x86_64-pc-windows-msvc`。启用 MSVC 工具链后，在干净的 Firecrawl 仓库根目录运行：

```powershell
 git apply 'C:\path\to\dsh-webscope\scripts\firecrawl-proxy.patch'
 git apply 'C:\path\to\dsh-webscope\scripts\firecrawl-rendering.patch'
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

`stage:firecrawl` 和 `npm pack` 都会对照 [构建脚本](scripts/firecrawl.mjs) 中固定的 SHA-256 校验可执行文件。工具链或构建路径不同时，哈希可能变化。更新二进制文件时，先核对构建来源，重跑网页读取和私有地址拦截测试，再更新固定的哈希并打包。包内附 [代理补丁](scripts/firecrawl-proxy.patch) 和 [渲染补丁](scripts/firecrawl-rendering.patch)。

项目采用 [AGPL-3.0-only](LICENSE) 许可证。

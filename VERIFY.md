# 改动与验证记录（zh/en + 无标识 + 屏幕采集）

基线：tag `v0.5.3` 源码（不是发布产物），分支 `zh-en-nologo`。
输出：`release/optical-transfer-receiver.html`、`release/optical-transfer-sender.html`。

## 1. 改了什么

| 项 | 做法 | 位置 |
| --- | --- | --- |
| 屏幕 / 窗口采集 | 设置区新增“输入源”（摄像头 / 屏幕），`getDisplayMedia` 走独立分支，停轨、`ended` 监听、状态行带 `displaySurface`；display 模式下隐藏摄像头与采集宽度 | `receive/main.ts`、`receive/index.html` |
| 语言只留中英 | 删掉 10 份 catalog，`registry/loaders/i18n-pages/tests` 同步 | `shared/i18n/*`、`build/i18n-pages.ts` |
| 去标识 | 页头 logo SVG、favicon / apple-touch-icon、页脚作者与 GitHub / Releases / 赞赏链接、首页赞赏卡、`og:*` 与 canonical、manifest 名称、协议文案里的品牌词全部移除；页脚只留 `版本 · build · AGPL-3.0-or-later` | 三份 HTML、`build/license-banner.ts`、`build/rewrite-standalone-links.ts`、`shared/style.css`、`shared/protocol.ts`、`vite.config.ts` |
| 减体积 | ① 去掉 `locateFile` 路径，wasm 只内联一份（−375 KB）；② 删 10 语言；③ 删死代码（support 模块、死 CSS、无用 meta） | `receive/worker.ts` 等 |

**许可未动**：`LICENSE` / `NOTICE` 保留；产物头部保留 AGPL-3.0-or-later 与来源指针（含对 zxing-cpp 的 Apache-2.0 声明）。这是 AGPL 的硬性义务，删掉就不再合规。

## 2. 体积

| 版本 | receiver | 说明 |
| --- | --- | --- |
| 官方 v0.5.3 产物 | 1,002,595 B | 参照 |
| 源码重建基线 | 1,002,722 B | 差 127 B 为版本戳 |
| 去重 wasm 后 | 627,821 B | |
| 删 10 语言后 | 486,502 B | |
| **加采集 + 去标识后** | **486,247 B** | 相对基线 −51.5%；sender 105,760 B（原 248,862 B） |

## 3. 已验证（可复现）

```powershell
npm ci --engine-strict=false --no-audit --no-fund   # .npmrc 里 engines.node>=24，本机 node 22
npm test                                            # 142/142 通过
npm run build                                       # 含三份 HTML 内联文案与 catalog 一致性校验
npm run build:standalone                            # 出 release 里的两个单文件
```

- 构建：i18n 一致性校验通过（任意一处内联文案和 catalog 不一致都会 fail-fast）。
- 测试：142 项全绿，含编码/解码、喷泉码、帧判定、i18n 键覆盖。
- 产物静态审计（receiver）：`getDisplayMedia` ×3、`cfg-source` ×2、`displaySurface` ×1；`Decimen` / `buymeacoffee` / `brand-logo` / `apple-touch` / `decimen.app` / `canonical` 均为 0；中文、英文文案各一份。
- 真实浏览器（Chrome 158，`http://127.0.0.1:8788`）实测 UI：页头只剩 “OPTICAL TRANSFER”；输入源下拉为“摄像头 / 屏幕 / 窗口”；切到屏幕后按钮变为“开始屏幕采集”，摄像头与采集宽度置灰；页脚只剩版本 + AGPL；语言下拉只有 English / 简体中文。
- 无显示能力的环境（headless）实测失败路径：状态行 `✗ 屏幕采集：Not supported`，按钮复位，不残留半开状态。

## 4. 端到端实测（2026-12-17，Chrome 158，Windows）

用 4 MB 随机文件、发送端共享“指定窗口”跑通，接收端完成后直接给出“文件已恢复”——该状态只有在 `verifyFile()` 的 SHA-256 校验通过后才会出现（`receive/main.ts:1213`）。

| 发送端网格 | 采集窗口 | 采集 fps | 解码 fps | goodput | 4 MB 用时 |
| --- | --- | --- | --- | --- | --- |
| 1 码 | 884×842 | 40 | 39 | 126.8 KB/s | 49 s |
| 4 码 | 1304×1002 | 59–60 | 238 | **642–650 KB/s** | ~15 s |

结论：**屏幕采集不是瓶颈**，4 码 × 60 fps 下比官方桌面→手机 418.5 KB/s 还快。单码时的 120 KB/s 来自发送端——每帧只装 2,953 B，且发送窗口被遮挡/后台时 rAF 被限流（页面自己会提示“数据流冻结了 N 秒”），帧率掉到 40 就只剩 118 KB/s。

### 4.1 网格 1 / 4 / 9 同条件对比

装置：发送端窗口 1400×1380、点开后进入 `qr-full`（画布 1110×1110），接收端共享**整屏** 2560×1440，每帧 2,953 B、ECC L、60 fps 请求，载荷 4 MB。整屏采集把帧率压到 20–30 fps，所以这组数字只在组内可比（窗口采集能到 60 fps，见上表）。

| 网格 | 每码像素 | 采集 fps | 解码 fps | goodput |
| --- | --- | --- | --- | --- |
| 1（1×1） | 1110 | 23–28 | 24–27 | 73–76 KB/s |
| 4（2×2） | 555 | 15–23 | 57–76 | 183–209 KB/s |
| 9（3×3） | 370 | 15–33 | 61–129 | **227–237 KB/s** |

两个可直接用的结论：

- 采集帧率被压低时（整屏共享、窗口很大、机器忙），码数就是唯一的补偿手段，9 码 > 4 码 > 1 码。
- 码数增加会让每个码的模块变细：`每码像素 ÷ 模块数`。V40 是 185 模块（含留白），9 码时 370/185 ≈ 2.0 px/模块，已经接近下限；实测解码比例约 40%。想要接近 100% 的解码率需要 ≥3 px/模块，即每码 ≥550 px。

### 4.2 实机复核（用户机，2026-12-17）

发送端 2,953 B / ECC L / 60 fps，接收端 Chrome 158、6 个解码线程：

| 发送端网格 | 共享对象 | 画布 | 每码 | 采集 fps | 解码 fps | goodput |
| --- | --- | --- | --- | --- | --- | --- |
| 9（3×3） | Chrome 标签页 2560×1270 | 600 | 200 px | 16–19 | 51 | 106–155 KB/s |
| 4（2×2） | 发送端窗口 1272×892 | ~800 | 400 px | 53–56 | 111 | 302 KB/s |

同样 4 码，只要把窗口拉高到约 1300（画布 ~1200，每码 ~600 px、3.2 px/模块），解码率能从 50% 升到 90%+，理论上限 `56 × 4 × 2,931 ≈ 620 KB/s`——与第 4 节窗口采集实测的 642–650 KB/s 吻合。

顺带纠正一处：`2,953 B` 的 QR 是 **V40 = 177 模块**，加左右各 4 模块留白是 185。

发送端网格最终保留 **1（1×1）、4（2×2）、9（3×3）**。删除记录：2（1×2）、6（2×3）非方形，方形显示预算下不会给每个码更多像素，实测无法还原；9（3×3）在 2560×1440、60 fps 下比 4 码慢一倍（上表），但在「视频采集卡 1080p30 共享另一块屏」这种帧率被卡在 30 fps 的场景里，码数是唯一能换回吞吐的手段，故保留为可选档。

复现脚本：`.verify/exp-grid2.mjs`、`.verify/measure.mjs`（网格对比，含全屏与整屏采集）、`.verify/hash.mjs`。

## 5. 已知取舍

- 采集分辨率跟随共享选择（窗口/整屏），不像摄像头那样有“采集宽度”，因此 display 模式下该控件置灰。共享**发送端窗口**比共享整屏快得多：一是捕获面小、帧率高，二是 QR 占画面比例高，冷启动全帧扫描少。
- 想跑满带宽：发送端「网格」设 4、窗口拉到约 1300×1300 并保持前台，接收端共享这个窗口。
- 网格只保留 1×1 / 2×2；非方形的 1×2、2×3 会让排布变窄而每个码不变大，3×3 则把每码像素除以九，实测都不如 2×2。
- iOS Safari 不支持 `getDisplayMedia`，接收端在 iOS 上只有摄像头可用。
- 产品名统一为 “Optical Transfer / 光传输”；仓库内 MIME 常量 `application/vnd.decimen.snippet` 与 localStorage 键未改，属协议/存储标识，改动会破坏与上游互通。

## 6. 极简发送端：105,646 B → 9,988 B（2026-12-17）

目标是把发送端压到 10 KB。做法是**新开一条构建线**，不碰 `send/` 与 `npm run build:standalone`（全量发送端仍是 105,646 B）。

| 台阶 | 产物字节 | 做了什么 |
| --- | --- | --- |
| 起始 | 38,254 | 新入口 `send-min/`：删 PNG/APNG/ZIP 导出、snippet、分享弹窗、demo/benchmark 面板、整套 i18n（中文硬编码）、重写 CSS |
| 12,593 | 12,593 | 用桩件把 `qrcode` 置空实测：该库独占 25,661 B |
| 16,181 | 16,181 | 换成自研编码器 `send-min/qr.ts`（byte 模式 / ECC L / 掩码固定 4 / V1–40），版本表由 `build/gen-qr-versions.ts` 从 `qrcode` 自身表生成 |
| 10,633 | 10,633 | 加 `build/compress-inline-page.ts`：CSS + 标记 + 模块脚本合成 JSON → deflate-raw → base64 → 运行时用原生 `DecompressionStream("deflate-raw")` 还原后 `import(blob)`（无 pako、无 eval） |
| **9,988** | **9,988** | 压缩后仅剩的字节里再抠：样式并入 body 标记、`atob` 合并、内联 `fitQrDisplaySize`、复用 2D 上下文、精简标记/CSS/横幅 |

- 构建：`npx vite build --config vite.config.min.ts` → `dist-min/send-min/index.html`，**9,988 B（9.99 kB），gzip 7.65 kB**。
- 压缩比参考：同一 payload 用 brotli q11 只到 6,370 B，但 Chrome 的 `DecompressionStream` 不支持 brotli，换解码器要多带 1–3 KB 代码，净亏，故用 deflate。
- zlib 参数已试到头：level 9 / memLevel 9 与默认只差 3 B。

验证（全部可复现）：

1. `node --import tsx --test tests/qr-min.test.ts` → 3/3；与 `qrcode` 库**逐模块全等**（V1/2/5/7/10/12/20/22/27/32/36/38/40，多档长度）。
2. `node --import tsx .verify/decode-check.ts` → 用仓库自带的 zxing wasm（`vendor/decimen-codec`）`readFull` 真解码极简编码器出的帧，**3/3 字节完全一致**（2,953 B/帧、V40 177 模块）。
3. 内置浏览器实跑（`http://127.0.0.1:8799/send-min/index.html`，服务 root = `dist-min`）：页面正常渲染（标题、控件、深色底），选 4 MB 文件后状态显示 `已发 30 帧 · 87 KB · V40 ×4`、画布 740×740（2×185、2 倍缩放）、像素不透明；切 9 码 → 555×555、30 fps 均生效。

本轮踩到的真 bug（都只有实际打开页面才会暴露）：

- `compress-inline-page` 原先用一个组合正则提取 head 标签，`<title>` 吞掉自己的 `</title>` 和正文，浏览器把整页当标题文本渲染，页面全白。改为分别匹配 `meta charset` 与 `<title>…</title>`。
- 极简编码器调试期还有两处：BCH 位移应取 `totalBits − dataBits`；对齐图案落在第 6 行/第 6 列时必须**画上去并覆盖时序线**（漏画 8 个正好差 200 个模块，数据位整体错位）。

环境注意：内置浏览器是 headless、viewport 0×0，`requestAnimationFrame` 完全不触发，验证出帧时要临时用 `setTimeout` 垫片替换 rAF；真实 Chrome 无此问题。
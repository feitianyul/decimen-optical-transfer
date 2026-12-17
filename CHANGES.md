# 相对上游 v0.5.3 的改动清单

上游：<https://github.com/bashalarmistalt/decimen-optical-transfer>，基线 `v0.5.3`（commit `5301fc2`）。
本分支：`zh-cn`，全部改动完成于 **2026-12-17**。改动内容与下表的对应关系，可用
`git diff v0.5.3..zh-cn -- <文件>` 逐个核对。

一句话概括：**只做三件事——接收端能采集另一块屏、界面只留中英文并去掉标识、发送端另外给一个 9,988 B 的极简版。**

## 一、接收端：只留中英 + 去标识 + 薄化体积（1,002,595 B → 486,235 B）

| 文件 | 改动 |
| --- | --- |
| `receive/worker.ts` | 删除 emscripten 的 `locateFile`，让胶水代码自己 `new URL("decimen_codec.wasm", import.meta.url)` 解析 wasm，单文件产物不再内联两份路径映射（1,002,722 → 627,821 B） |
| `shared/i18n/locales/*` | 删除 `ar/de/es/fr/hi/it/ja/ko/pt-br/ru` 共 10 个语言包；`en.ts`、`zh-hans.ts` 清空产品名 |
| `shared/i18n/registry.ts`、`messages.ts`、`loaders.ts`、`loaders.inline.ts` | 同步只保留 `en` 与 `zh-hans` 两条加载路径 |
| `build/i18n-pages.ts`、`build/rewrite-standalone-links.ts`、`build/use-inline-variants.ts` | 适配双语言与去标识后的产物重写 |
| `build/license-banner.ts` | 去标识后的版权横幅；本轮新增 `compact` 参数供极简构建使用 |
| `receive/support.ts`、`receive/support.inline.ts` | 删除（赞助/赞赏相关） |
| `index.html`、`receive/index.html`、`shared/style.css` | 去掉页头 logo SVG、页脚作者/GitHub/Releases/赞助链接、apple-touch-icon、赞赏卡、og/canonical/manifest 名称 |
| `tests/i18n.test.ts` | 跟进双语言 |

红线：`LICENSE`、`NOTICE` 未动；产物头保留 `AGPL-3.0-or-later` 与 zxing-cpp 的 `Apache-2.0` 声明；
`application/vnd.decimen.snippet`、`decimen:locale` 等协议/存储常量一律未改。

## 二、接收端：新增屏幕/窗口采集（新功能）

| 文件 | 改动 |
| --- | --- |
| `receive/main.ts` | 新增 `#cfg-source`（camera / display）；`acquireDisplay()` 走 `getDisplayMedia`，只用 `frameRate:{ideal:fps}`，遇 `TypeError` 退回 `video:true`；`endCapture()` 做 `captureGen++`、停轨、清计时器；`start()` 按源分叉并区分 `NotAllowedError` 与 `OverconstrainedError`；屏幕模式置灰「采集宽度」、跳过摄像头专属设置、状态行显示 `displaySurface` |
| `receive/index.html`、`shared/i18n/locales/*` | 新增输入源下拉与 8 条中英文案 |
| `tests/protocol.test.ts`、`shared/protocol.ts` | 跟进协议层小改动 |

## 三、发送端：网格与帧参数（105,646 B，功能保留）

| 文件 | 改动 |
| --- | --- |
| `send/main.ts`、`send/index.html` | 网格由 1/2(1×2)/4(2×2)/6(2×3) 改为 1/4/9，删非方形档位；多码错峰翻码；窗口被遮挡导致 rAF 限流时状态行提示「数据流冻结了 N 秒」；点画布全屏 |
| `shared/*`（发送设置相关） | 每帧字节可选 500/1000/1465/1850/2331/2953，默认 2953 |

保留：PNG/APNG/ZIP 导出、snippet、分享弹窗、demo/benchmark 面板、中英双语。

## 四、极简发送端：新增第二条构建线（105,646 B → 9,988 B）

| 文件 | 改动 |
| --- | --- |
| `send-min/index.html`、`send-min/main.ts` | 新入口：中文硬编码，只留「选文件 → 播出二维码」，保留网格 1/4/9、帧率 15/24/30/60、每帧字节 1465/2331/2953、尺寸输入、全屏、冻结告警 |
| `send-min/qr.ts`、`send-min/qr-versions.ts` | 自研 QR 编码器（byte 模式 / ECC L / 掩码固定 4 / V1–40），替换 `qrcode` 库（该库独占 25,661 B）；版本表由 `build/gen-qr-versions.ts` 从 `qrcode` 自身表生成 |
| `build/gen-qr-versions.ts` | 生成上述版本参数表 |
| `build/compress-inline-page.ts` | 整页压缩：CSS + body 标记 + 模块脚本 → `deflateRaw` level 9 → base64 → 运行时用原生 `DecompressionStream("deflate-raw")` 还原后 `import(Blob)`，无 pako、无 eval |
| `vite.config.min.ts` | 极简构建入口（不改 `vite.config.ts`，完整版构建不受影响） |
| `tests/qr-min.test.ts` | 自研编码器与 `qrcode` 库逐模块等价测试（V1/2/5/7/10/12/20/22/27/32/36/38/40） |

协议与完整发送端完全一致（同一套 `shared/protocol.ts`、`shared/fountain.ts`），接收端无需改动。

## 五、构建产物与文档

| 文件 | 说明 |
| --- | --- |
| `release/optical-transfer-receiver.html` | 486,235 B，接收端 |
| `release/optical-transfer-sender.html` | 105,646 B，完整发送端 |
| `release/optical-transfer-sender-min.html` | 9,988 B，极简发送端 |
| `README.md` / `README.upstream.md` | 中文说明 / 上游原说明 |
| `VERIFY.md` | 验证记录（含瘦身台阶与实测数据） |
| `.gitattributes` | `release/*.html -text`，避免 autocrlf 改写产物字节数 |

三个 HTML 与 `npm run build:standalone`、`npx vite build --config vite.config.min.ts` 的产物字节完全一致。
# 光传输（Optical Transfer）自用改造版

> **非官方改造版。** 本仓库是 [bashalarmistalt/decimen-optical-transfer](https://github.com/bashalarmistalt/decimen-optical-transfer) `v0.5.3` 的衍生版本，由本人修改，**与上游作者无关，也未获其背书**；问题请提在本仓库，不要打扰上游。
>
> 修改日期：**2026-12-17**。逐文件改动见 [`CHANGES.md`](CHANGES.md)，可用 `git diff v0.5.3..zh-cn` 复核。按 AGPL-3.0-or-later 第 5 条，此处声明：本仓库修改了上游文件并新增了文件，清单与日期以该文件为准。

把文件变成一串二维码动画，用屏幕播放、摄像头或视频采集卡接收，从而在两个物理隔离的设备之间传文件。本项目基于上游 [decimen-optical-transfer](https://github.com/bashalarmistalt/decimen-optical-transfer) `v0.5.3` 改造，改造目标只有三条：**能采集另一块屏、只留中英文、体积尽量小**。

三个产物都是**单文件 HTML**，双击即可用，不需要安装、不需要联网：

| 文件 | 体积 | 用途 |
| --- | --- | --- |
| `release/optical-transfer-receiver.html` | 486,235 B | 接收端。摄像头或屏幕采集 → 实时解码 → 还原文件 |
| `release/optical-transfer-sender.html` | 105,646 B | 完整发送端。功能齐全，含 PNG/APNG/ZIP 导出、分享、中英双语 |
| `release/optical-transfer-sender-min.html` | 9,988 B | 极简发送端。只保留「选文件 → 播出二维码」，体积是完整版的 9.5% |

典型用法：发送端在 A 机选文件并点画布全屏 → 接收端在 B 机把输入源设为「屏幕/窗口」并共享 A 机那块屏（或接采集卡），等进度走完。

---

## 一、接收端改了什么（1,002,595 B → 486,235 B，-51.5%）

1. **不再显式指定 wasm 路径**：删掉 `receive/worker.ts` 里的 emscripten `locateFile`，让胶水代码自己 `new URL("decimen_codec.wasm", import.meta.url)` 解析。单文件产物因此不必内联两份路径映射（1,002,722 → 627,821 B）。
2. **只保留 `en` 与 `zh-hans`**：删掉其余 10 个语言包，同步改 registry、加载器、i18n 页面与测试（→486,502 B）。
3. **去标识**：清空语言包里的产品名、三份 HTML 的内联文案、页头 logo SVG、页脚作者/GitHub/Releases/赞助链接、`decimen_logo.svg`、apple-touch-icon、赞赏卡、og/canonical/manifest 名称；同步改 `build/rewrite-standalone-links.ts` 与 `build/license-banner.ts`，删除 `receive/support*.ts`（→486,235 B）。
   - 红线：`LICENSE` / `NOTICE` 不删；产物头保留 `AGPL-3.0-or-later` 与 zxing-cpp 的 `Apache-2.0` 声明；页脚只留 `v0.5.3 · build xxx · AGPL-3.0-or-later`。
4. **新增输入源选择**：`#cfg-source`（摄像头 / 屏幕），屏幕模式走 `getDisplayMedia`，可共享单个窗口或整块屏。`acquireDisplay()` 只用 `frameRate:{ideal:fps}`，遇到 `TypeError` 退回 `video:true`；`endCapture()` 里做 `captureGen++`、停轨、清计时器，避免切源后残留循环；`start()` 按源分叉并区分 `NotAllowedError` 与 `OverconstrainedError`；屏幕模式下置灰「采集宽度」并跳过摄像头专属设置，状态行显示 `displaySurface`。
5. **解码线程可调 1–8**：默认按核数取，实测本机（i7-12650H，6P+4E/16 线程）约 238 次解码/秒，单次 ≈25 ms。
6. **协议不变**：`application/vnd.decimen.snippet`、`decimen:locale` 等 localStorage 键与 MIME 常量一律保留，保证与上游产物互通。

## 二、完整发送端改了什么（105,646 B）

1. **网格档位从 1/2/4/6 改为 1/4/9**：删除非方形的 1×2、2×3（方形显示预算下每个码并不会更大，实测还原不了）；保留可选 3×3，专给「视频采集卡 1080p30 共享另一块屏」这种帧率被卡死的场景——帧率上不去时，码数是唯一能换回吞吐的手段。
2. **每码每帧字节可调**：`500 / 1000 / 1465 / 1850 / 2331 / 2953`，默认 `2953`（QR V40 + ECC L 的物理上限）。9 码时通常要降到 `2331`，因为版本降低后每模块占的像素变多，更容易被采到。
3. **错峰翻码 + 冻结告警**：多码时逐个刷新，避免整屏同时变脸；窗口被遮挡或切到后台导致 `requestAnimationFrame` 被限流时，状态行会显示「数据流冻结了 N 秒」，不再看起来像卡死。
4. **点画布全屏**：共享发送端窗口比共享整屏快得多（捕获面小、帧率高、二维码占画面比例大）。

## 三、极简发送端改了什么（105,646 B → 9,988 B，-90.5%）

新开了一条构建线，完全不动 `send/` 与完整版产物。

1. **砍功能**：删除 PNG/APNG/ZIP 导出（把二维码动画导出成文件、拿到别处离线播放的那条路，占近 40% 体积）、snippet 模式、分享弹窗、demo/benchmark 面板、整套 i18n 框架——中文直接硬编码，CSS 重写（38,254 B）。
2. **换掉 `qrcode` 库**：实测该库独占 25,661 B（68%）。自研编码器 `send-min/qr.ts` 只做 byte 模式、ECC L、掩码固定 4、版本 1–40；版本参数表由 `build/gen-qr-versions.ts` 从 `qrcode` 包自身的表生成，输出与参考库**逐模块全等**（16,181 B）。
3. **整页压缩内联**：`build/compress-inline-page.ts` 把 CSS + body 标记 + 模块脚本合成一个 JSON → `deflateRaw` level 9 → base64，塞进 `<script id="d" type="text/plain">`；bootstrap 用浏览器原生 `DecompressionStream("deflate-raw")` 解压、`JSON.parse`、注入，再 `import(URL.createObjectURL(new Blob(...)))` 执行模块。没有 pako，没有 eval（10,633 B）。
4. **最后 600 字节**：样式并入 body 标记、`atob` 与 `Uint8Array.from` 合并成一句、内联 `fitQrDisplaySize`、复用两个 2D 上下文、精简标记/CSS/版权横幅（9,988 B，gzip 7.65 kB）。
5. **协议与完整版完全一致**：同一套 `shared/protocol.ts` 与 `shared/fountain.ts`，V40/L、每帧 2,953 B、4 码 60 fps 约 700 KB/s 上限（实测 642–650 KB/s），现有接收端无需任何改动即可解码。

再往下压收益很小：同一份内容 brotli 只到 6,370 B，但 Chrome 的 `DecompressionStream` 不支持 brotli，换解码器要多背 1–3 KB 代码，净亏；zlib 的 level/memLevel 调到头只差 3 B。**10 KB 基本就是这个功能集的下限**，要继续瘦只能砍功能（例如去掉尺寸/帧率选择器、固定 4 码 60 fps，约再省 200 B）。

---

## 构建

```bash
npm ci --engine-strict=false                  # 仓库 .npmrc 有 engine-strict=true，要求 node>=24
npm run build:standalone                      # → dist-standalone/decimen-{sender,receiver}.html
npx vite build --config vite.config.min.ts    # → dist-min/send-min/index.html（极简版）
```

`release/` 下三个文件与上述构建产物字节完全一致，仅文件名不同。

## 验证

- `node --import tsx --test tests/qr-min.test.ts` → 3/3，自研编码器与 `qrcode` 库逐模块全等（覆盖 V1/2/5/7/10/12/20/22/27/32/36/38/40 多档长度）。
- 用仓库自带 zxing wasm（`vendor/decimen-codec`）对自研编码器输出的帧做真实解码 → 字节完全一致（2,953 B/帧、V40 177 模块）。
- 实机（Chrome，2560×1440）：窗口共享 1304×1002、4 码、60 fps，642–650 KB/s，4 MB 文件约 15 s 传完，接收端 SHA-256 校验通过。
- 详细记录见 [`VERIFY.md`](VERIFY.md)；上游原始说明见 [`README.upstream.md`](README.upstream.md)。

## 许可证

上游为 **AGPL-3.0-or-later**，本仓库的改动同样以 AGPL-3.0-or-later 发布；其中 zxing-cpp 相关部分为 **Apache-2.0**，见 `LICENSE` 与 `NOTICE`。每个产物的文件头都保留了许可声明与上游源码地址。

## 已知限制

- 发送端窗口被遮挡或切到后台时，浏览器会限流 `requestAnimationFrame`，吞吐直接掉到 0；共享窗口时务必保持前台。
- iOS Safari 不支持 `getDisplayMedia`，接收端在 iOS 上只有摄像头可用。
- 网格 9 在 60 fps、大分辨率屏幕上比 4 码慢一倍，只在采集帧率被压到 30 fps 及以下时才有优势。
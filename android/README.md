# 安卓接收端（仅接收）

一个薄 WebView 外壳，装在里面的就是 `release/optical-transfer-receiver.html` 本身——和桌面端浏览器跑的是**同一份**解码实现（同一份 zxing wasm、同一套喷泉码协议）。所以手机端不需要重写协议层，也就不会出现"能扫到但拼不回来"这类只在移动端复现的不兼容。

外壳只做三件事：

1. **给摄像头权限**：`WebChromeClient.onPermissionRequest` 里 `grant`，系统权限没给时先 `requestPermissions` 再回头放行。
2. **屏幕常亮**：`FLAG_KEEP_SCREEN_ON`，对着一块屏幕拍几分钟不会熄屏。
3. **藏掉「屏幕采集」**：安卓 WebView 没有 `getDisplayMedia`，页面上留这个选项只会让人以为坏了。页面加载完就把 `#cfg-source` 里非 `camera` 的项删掉并锁回 camera。

安全上下文：`getUserMedia` 只在 HTTPS / localhost 下可用，所以用 `WebViewAssetLoader` 把 `assets/` 映射到 `https://appassets.androidplatform.net/assets/...`，而不是 `file://`。这是能出画面的关键，直接把 HTML 丢进 `file://` 里摄像头会被静默拒绝。

## 构建

```sh
# 1) 把接收端页面拷进 assets（接收端 HTML 自包含，wasm 以 data: URL 内联，只有这一个文件）
sync-assets.sh

# 2) 出包（需要 Gradle 8.7 + JDK 17 + Android SDK platform 35 / build-tools 35.0.0）
ANDROID_HOME=/path/to/sdk gradle assembleDebug
# 产物：app/build/outputs/apk/debug/app-debug.apk
```

仓库里不放 `gradle-wrapper.jar`（二进制），用系统 Gradle 8.7 或 CI 里 `gradle-version: 8.7` 固定版本。

## 出正式包（自签名）

仓库里不放证书。签名参数从 gradle 属性或环境变量读：

```sh
keytool -genkeypair -keystore optical-release.jks -alias optical \
  -keyalg RSA -keysize 4096 -validity 10950 -dname "CN=Optical Transfer Receiver, O=you, C=CN"

gradle assembleRelease \
  -PstoreFile=$PWD/optical-release.jks -PstorePassword=*** \
  -PkeyAlias=optical -PkeyPassword=***
# 产物：app/build/outputs/apk/release/app-release.apk
```

不给 `-PstoreFile` 时 release 产物是未签名的（装不上），属预期行为。

## 已知边界

- 只做接收。发送端仍需在电脑上开浏览器跑，摄像头对着手机屏幕即可。
- `minSdk 26`，`targetSdk 35`，权限只有 `CAMERA`，不联网、不读写存储、无第三方 SDK。
- 解码线程数、网格数、每帧字节数这些参数都在页面自己的设置里，和桌面端一致。
- 真机差异主要在两处：WebView 版本（Chrome 内核太老会缺新 API）与相机对焦。对焦不实会直接掉解码率，扫码时把手机架稳、别手持。

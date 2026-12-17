// 安卓接收端：一个 WebView 外壳，装在里面的就是 release/optical-transfer-receiver.html
// 本身（构建时由 CI 或本地脚本拷到 app/src/main/assets/receiver.html）。这样手机端与桌面
// 端跑的是同一份解码实现（zxing wasm + 同一套协议），不会因为重写协议层而产生不易察觉的
// 不兼容。外壳只负责三件事：授予摄像头权限、保持屏幕常亮、隐藏「屏幕采集」这个安卓上
// 没有的输入源。

plugins {
    id("com.android.application")
}

android {
    namespace = "app.opticaltransfer.receiver"
    compileSdk = 35

    defaultConfig {
        applicationId = "app.opticaltransfer.receiver"
        minSdk = 26
        // WebView 的 getUserMedia 要求安全上下文；用 WebViewAssetLoader 走
        // https://appassets.androidplatform.net 而不是 file://，所以 26 起都可以。
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    // 自签名发布证书：keystore 与口令从 gradle 属性（或环境变量）读，不进仓库。
    // 用法见 android/README.md：gradle assembleRelease -PstoreFile=... -PstorePassword=...
    //   -PkeyAlias=... -PkeyPassword=...
    signingConfigs {
        create("selfsigned") {
            val sf = (project.findProperty("storeFile") ?: System.getenv("OTS_STORE_FILE")) as String?
            if (sf != null && file(sf).exists()) {
                storeFile = file(sf)
                storePassword = (project.findProperty("storePassword") ?: System.getenv("OTS_STORE_PASSWORD")) as String?
                keyAlias = (project.findProperty("keyAlias") ?: System.getenv("OTS_KEY_ALIAS") ?: "optical") as String
                keyPassword = (project.findProperty("keyPassword") ?: System.getenv("OTS_KEY_PASSWORD")) as String?
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            // 有证书就用自签名证书，没有就保持未签名（此时产物不能直接装）。
            signingConfig = if (signingConfigs.getByName("selfsigned").storeFile != null) {
                signingConfigs.getByName("selfsigned")
            } else {
                null
            }
        }
        debug {
            applicationIdSuffix = ""
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources.excludes += setOf("META-INF/*.kotlin_module", "DebugProbesKt.bin")
    }
}

dependencies {
    // WebViewAssetLoader：把 assets 目录映射到 https://appassets.androidplatform.net，
    // 拿到安全上下文，getUserMedia 才可用。
    implementation("androidx.webkit:webkit:1.11.0")
}

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// 画面は companion/web・3Dモデル・人格データをそのまま同梱する（android-memo と同じ方式）。
val grauAssets = layout.buildDirectory.dir("generated/grauAssets")
val copyGrau by tasks.registering(Sync::class) {
    into(grauAssets.map { it.dir("grau") })
    from(rootProject.file("../companion/web")) { exclude("preview.png", "preview-settings.png") }
    from(rootProject.file("../companion/model")) { include("grau3d.html") }
    from(rootProject.file("../companion/persona")) { include("persona.json", "talk.json") }
}

android {
    namespace = "com.ajidaze.grau"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.ajidaze.grau"
        minSdk = 26
        targetSdk = 35
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "1." + (System.getenv("GITHUB_RUN_NUMBER") ?: "0")
        ndk { abiFilters += listOf("arm64-v8a") }   // 実機は arm64 のみ。サイズを抑える
    }

    // android-memo と同じ固定の鍵（同じ Secrets から復元）。
    signingConfigs {
        create("fixed") {
            storeFile = file("signing.p12")
            storeType = "pkcs12"
            storePassword = System.getenv("SIGNING_PASSWORD")
            keyAlias = "wataamemo"
            keyPassword = System.getenv("SIGNING_PASSWORD")
        }
    }

    buildTypes {
        release {
            // MediaPipe（protobuf・JNI）の縮小は壊れやすいので行わない
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("fixed")
        }
        debug {
            signingConfig = signingConfigs.getByName("fixed")
        }
    }

    buildFeatures { buildConfig = true }
    sourceSets["main"].assets.srcDir(grauAssets)

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    packaging { jniLibs.useLegacyPackaging = true }
}

dependencies {
    implementation("com.google.mediapipe:tasks-genai:0.10.24")
}

tasks.named("preBuild") { dependsOn(copyGrau) }

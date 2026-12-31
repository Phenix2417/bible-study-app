plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.phenix2417.biblestudy"
    compileSdk = 34

    defaultConfig {
        // The same app as the Expo-built ones (com.phenix2417.biblestudy), signed with the GitHub key since v415.
        applicationId = "com.phenix2417.biblestudy"
        minSdk = 26
        targetSdk = 34
        // The GitHub build number (the APK workflow's run number): the app compares it with the newest release.
        val build = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionCode = build
        versionName = "build $build"
    }

    // One signing key for every build (mobile/release, in this private repository), so each APK installs over the last.
    val keyPassword = rootProject.file("../mobile/release/keystore-password.txt").takeIf { it.exists() }?.readText()?.trim() ?: ""
    signingConfigs {
        create("app") {
            storeFile = rootProject.file("../mobile/release/release.keystore")
            storePassword = keyPassword
            keyAlias = "biblestudy"
            this.keyPassword = keyPassword
        }
    }

    buildTypes {
        debug { signingConfig = signingConfigs.getByName("app") }
        release {
            isMinifyEnabled = true; isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.getByName("app")
        }
    }

    packaging { resources.excludes += setOf("kotlin/**", "META-INF/**", "DebugProbesKt.bin") }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    lint { checkReleaseBuilds = false }
    kotlinOptions { jvmTarget = "17" }
    // The screens (the web app's build) go in uncompressed: they're read as they're shown.
    androidResources {
        noCompress += listOf("html", "js", "css", "json", "png", "ttf", "svg", "hbc")
        // (The web build keeps its scripts in _expo/: Android leaves out folders starting with "_" unless told.)
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:!CVS:!thumbs.db:!picasa.ini:!*~"
    }
}

// One library: androidx.core, for FileProvider (photos taken with the camera for the page).
dependencies {
    implementation("androidx.core:core:1.13.1")
}

// The screens built into the APK: the web app's build (mobile/dist, made before this by the workflow) as assets/ui,
// with ui/version.json = APP_VERSION (mobile/src/version.ts), so the app can tell whether downloaded screens are newer.
val uiAssets = layout.buildDirectory.dir("generated/uiassets")
val copyUi = tasks.register<Copy>("copyUi") {
    val dist = rootProject.file("../mobile/dist")
    from(dist) { exclude("sw.js", "sw-*.js") }
    into(uiAssets.map { it.dir("ui") })
    val version = Regex("APP_VERSION = (\\d+)").find(rootProject.file("../mobile/src/version.ts").readText())?.groupValues?.get(1) ?: "0"
    inputs.property("version", version)
    doFirst { if (!dist.resolve("index.html").exists()) throw GradleException("Build the web app first: cd mobile && npm run export:web") }
    doLast { uiAssets.get().file("ui/version.json").asFile.writeText("{\"version\": $version}\n") }
}
android.sourceSets.getByName("main").assets.srcDir(uiAssets)
tasks.named("preBuild") { dependsOn(copyUi) }

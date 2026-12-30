import java.net.URI
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val keystoreProps = Properties().apply {
    val externalPropsPath = System.getenv("ANDROID_KEYSTORE_PROPS")
    val propsFile = if (!externalPropsPath.isNullOrBlank()) {
        file(externalPropsPath)
    } else {
        rootProject.file("keystore.properties")
    }
    if (propsFile.exists()) {
        propsFile.inputStream().use { load(it) }
    }
}

fun signingProp(envKey: String, propKey: String): String? {
    val fromEnv = System.getenv(envKey)?.trim()
    if (!fromEnv.isNullOrEmpty()) return fromEnv
    val fromProp = keystoreProps.getProperty(propKey)?.trim()
    return if (!fromProp.isNullOrEmpty()) fromProp else null
}

val liveAppUrl = (project.findProperty("DABERHA_APP_URL") as? String)
    ?.trim()
    ?.takeIf { it.startsWith("https://") }
    ?: System.getenv("DABERHA_APP_URL")?.trim()?.takeIf { it.startsWith("https://") }
    ?: "https://daberha-ai.ai.studio/"

val liveAppHost = runCatching { URI(liveAppUrl).host?.lowercase() }
    .getOrNull()
    ?.takeIf { it.isNotBlank() }
    ?: "daberha-ai.ai.studio"

val appVersionName = (project.findProperty("APP_VERSION_NAME") as? String)?.trim() ?: "1.0.5"
val appVersionCode = (project.findProperty("APP_VERSION_CODE") as? String)?.trim()?.toIntOrNull() ?: 6

val releaseStorePath = signingProp("ANDROID_KEYSTORE_PATH", "storeFile")
val releaseStorePassword = signingProp("ANDROID_KEYSTORE_PASSWORD", "storePassword")
val releaseKeyAlias = signingProp("ANDROID_KEY_ALIAS", "keyAlias")
val releaseKeyPassword = signingProp("ANDROID_KEY_PASSWORD", "keyPassword")
val hasReleaseSigning = !releaseStorePath.isNullOrBlank() &&
    !releaseStorePassword.isNullOrBlank() &&
    !releaseKeyAlias.isNullOrBlank() &&
    !releaseKeyPassword.isNullOrBlank() &&
    file(releaseStorePath).exists()

android {
    namespace = "ai.daberha.android"
    compileSdk = 35

    defaultConfig {
        applicationId = "ai.daberha.android"
        minSdk = 26
        targetSdk = 35
        versionCode = appVersionCode
        versionName = appVersionName

        buildConfigField("String", "PRIMARY_URL", "\"$liveAppUrl\"")
        manifestPlaceholders["appLinkHost"] = liveAppHost
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(releaseStorePath!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        debug {
            applicationIdSuffix = ".debug"
            isDebuggable = true
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
}

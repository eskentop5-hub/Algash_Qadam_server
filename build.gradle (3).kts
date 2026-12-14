// Android-оболочка «Первый шаг»: WebView открывает живой сайт (адрес передаётся при сборке: -PappUrl=https://...).
// Без сторонних библиотек: только Android SDK. Сайт сам работает офлайн (service worker) после первого открытия.
plugins {
    id("com.android.application")
}

val appUrl = ((project.findProperty("appUrl") as String?) ?: "").trim().trimEnd('/')
require(appUrl.startsWith("https://")) { "Укажите адрес живого сайта: -PappUrl=https://... (только https)" }
val appVersionCode = ((project.findProperty("appVersionCode") as String?) ?: "1").toInt()

android {
    namespace = "kz.juz40.firststep"
    compileSdk = 34

    defaultConfig {
        applicationId = "kz.juz40.firststep"
        minSdk = 24
        targetSdk = 34
        versionCode = appVersionCode
        versionName = "1.0.$appVersionCode"
        buildConfigField("String", "APP_URL", "\"$appUrl\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Для хакатона APK подписывается отладочным ключом сборщика. Для Google Play нужен свой ключ.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    lint {
        // Оболочка из одного экрана: проверка lint при сборке релиза не нужна и не должна останавливать сборку
        checkReleaseBuilds = false
        abortOnError = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

plugins {
	alias(libs.plugins.android.application)
	alias(libs.plugins.kotlin.compose)
	alias(libs.plugins.google.services)
}

/** release-please bumps version.txt; the code Play wants is derived from it. */
val appVersion = rootProject.file("version.txt").readText().trim()
val appVersionCode = appVersion.split(".").map(String::toInt).let { (major, minor, patch) ->
	major * 1_000_000 + minor * 1_000 + patch
}

android {
	namespace = "com.openmosh.app"
	compileSdk {
		version = release(37) { minorApiLevel = 2 }
	}
	defaultConfig {
		applicationId = "com.openmosh.app"
		minSdk = 26
		targetSdk = 37
		versionName = appVersion
		versionCode = maxOf(appVersionCode, 1)
	}
	buildTypes {
		release {
			isMinifyEnabled = true
			isShrinkResources = true
			proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
		}
		/** The release build under the debug key: installs over a debug build, for judging speed. */
		create("optimized") {
			initWith(getByName("release"))
			signingConfig = signingConfigs.getByName("debug")
			matchingFallbacks += "release"
			isProfileable = true
		}
	}
	compileOptions {
		sourceCompatibility = JavaVersion.VERSION_17
		targetCompatibility = JavaVersion.VERSION_17
	}
	buildFeatures {
		compose = true
	}
}

dependencies {
	implementation(project(":engine"))
	implementation(platform(libs.compose.bom))
	implementation(libs.compose.ui)
	implementation(libs.compose.foundation)
	implementation(libs.compose.material3)
	implementation(libs.activity.compose)
	implementation(libs.mlkit.segmentation.selfie)
	implementation(libs.mlkit.segmentation.subject)
	implementation(libs.litert)
	implementation(platform(libs.firebase.bom))
	implementation(libs.firebase.auth)
	implementation(libs.firebase.firestore)
	implementation(libs.credentials)
	implementation(libs.credentials.play.services)
	implementation(libs.googleid)
	implementation(libs.coroutines.play.services)
	testImplementation(libs.junit)
}

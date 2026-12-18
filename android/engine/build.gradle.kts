plugins {
	alias(libs.plugins.android.library)
	alias(libs.plugins.kotlin.serialization)
}

android {
	namespace = "com.openmosh.engine"
	compileSdk {
		version = release(37) { minorApiLevel = 2 }
	}
	defaultConfig {
		minSdk = 26
	}
	compileOptions {
		sourceCompatibility = JavaVersion.VERSION_17
		targetCompatibility = JavaVersion.VERSION_17
	}
}

dependencies {
	api(libs.serialization.json)
	testImplementation(libs.junit)
}

# ML Kit finds its parts by reflection; its own rule keeps these classes but not their constructors.
-keep class * implements com.google.firebase.components.ComponentRegistrar { <init>(); }

# Its native code registers every native method by name, unused ones included, or aborts.
-keepclassmembers,includedescriptorclasses class com.google.android.gms.internal.mlkit_vision_mediapipe.** {
	native <methods>;
}

# Credential Manager finds its Google Play services side by name.
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }

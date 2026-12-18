Guidance for the Android app. The root `AGENTS.md` still applies (git, commits, releases);
this file adds what's Android-only.

## Commands

Run from `android/`, with `JAVA_HOME` on a JDK 21 and `ANDROID_HOME` on an SDK holding
platform 37.2:

```bash
./gradlew :engine:testDebugUnitTest   # engine unit tests (JVM, no device)
./gradlew :app:assembleDebug          # debug APK in app/build/outputs/apk/debug
./gradlew :app:installDebug           # onto a connected phone
./gradlew lintDebug
```

Repo in WSL, phone on Windows: build in WSL and install with Windows' `adb.exe`, the
one that sees the phone (`installDebug` uses the WSL SDK's adb, which doesn't):
`./gradlew :app:assembleDebug && adb.exe install -r app/build/outputs/apk/debug/app-debug.apk`.
Android Studio 2026.2 on Windows can't sync a project in WSL: it rejects a JDK inside WSL,
and Gradle on its Windows JDK can't lock files on `\\wsl.localhost`. Open a Windows-side
clone in Studio instead. If Studio has put a Windows `sdk.dir` in `local.properties`,
Gradle in WSL falls back to `ANDROID_HOME` or `systemProp.android.home` in WSL's
`~/.gradle/gradle.properties`.

## Layout

- `engine/`: everything that isn't UI. The effect pack model, uniform resolving, effect
  clocks and the GLES renderer (`gl/`). Logic stays out of `gl/` so JVM tests reach it.
- `app/`: the Compose UI and the activity.
- `engine/src/main/assets/effects.json` is generated: never edit it by hand.

## Effects come from the web app

The web catalog (`src/lib/effects/catalog/`) is the source of truth. `bun run
export:android-fx` (repo root) writes `effects.json`: every effect's GLSL, params,
uniform bindings and curation. Syncing is deliberate: regenerate it in the Android
commit that needs it, together with any Kotlin the change asks for. An Android release
may run an older catalog than the web.

- Shaders are GLSL ES 3.00 and run unchanged. Match the web's conventions, not GL's:
  row 0 of every texture is the picture's top (`GLUtils.texImage2D` uploads that way),
  framebuffer draws use `u_flipY = 1` and the screen draw `-1`, filtering is NEAREST
  unless a pass asks for LINEAR, and `u_resolution` is the effect frame
  (`Uniforms.effectFrame`), not the render size.
- `Uniforms.resolve` mirrors `index-fx/bindings.ts`; `EffectClock` mirrors the
  renderer's `getEffectTime`. Change them together with the web side.
- An effect whose `uniforms` is null, or whose `handPort` lists something, needs Kotlin
  ported from its web file before it runs. The engine only runs `isSinglePass` effects
  so far: no pre-passes, feedback, audio, beat sync or hand-ported rules yet.
- `QuickRoll` is a stand-in for the web's curated mosh (`editor/curated-mosh.ts`), not a
  port of it.

## Conventions

- Tabs, like the web code (`.editorconfig`).
- `applicationId` is `com.openmosh.app`. It can never change once the app is on Play.
- `version.txt` is release-please's; `versionCode` is derived from it in
  `app/build.gradle.kts`. Never edit either by hand.

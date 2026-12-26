Guidance for the Android app. The root `AGENTS.md` still applies (git, commits, releases);
this file adds what's Android-only.

## Commands

Run from `android/`, with `JAVA_HOME` on a JDK 21 and `ANDROID_HOME` on an SDK holding
platform 37.2:

```bash
./gradlew :engine:testDebugUnitTest   # engine unit tests (JVM, no device)
./gradlew :app:testDebugUnitTest      # the app's own logic, same way
./gradlew :app:assembleDebug          # debug APK in app/build/outputs/apk/debug
./gradlew :app:installDebug           # onto a connected phone
./gradlew :app:installOptimized       # the release build under the debug key, for judging speed
./gradlew lintDebug
```

The database rules have their own suite, run from `android/firebase` against a local emulator:
`bun install` once, then `bun run test`, and `bun run deploy` puts the rules live.

When finishing Android work, install the debug build onto the connected phone with
`./gradlew :app:installDebug` (or `:app:assembleDebug` if no device is attached).

Repo in WSL: run the Linux Android Studio inside WSL (it opens through WSLg), with
the SDK and JDK in WSL too. Windows' Studio can't sync a project in WSL: it rejects a
JDK there, and Gradle on its Windows JDK can't lock files on `\\wsl.localhost`. Reach
the phone from WSL's `adb` over Wireless debugging (`adb connect <ip>:<port>` each
session; run `adb.exe kill-server` first if Windows' adb holds it). Studio's Live Edit
covers Compose code; a change under `gl/` or in `MoshView` needs a rerun.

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
  ported from its web file before it runs. The engine runs `isSinglePass` and `isMultiPass`
  effects (plain pre-passes at half size), plus hand-ported Glow and Audio Bars: no feedback,
  pre-pass skip rules or `isNoop` rules on a multi-pass effect yet.
- Aim for about 16 ms a frame at 1080x1350 on a mid-range phone (timed on an Adreno 620). Work
  that comes out smooth (blurs, distances, noise, streaks) goes into a pre-pass, a quarter of the
  pixels.
- `CuratedMosh` ports the web's curated mosh (`editor/curated-mosh.ts`, `rollCurated`)
  and `FrameCheck` its dead frame check (`editor/frame-check.ts`). Change them together.
  On purpose, only Android weighs restyling over bending (`WEIGHTS`, `BENDING`): its feed is
  mostly faces.

## Look

- Every screen is built from `Controls.kt` (rows, pills, sheets, scrims, toasts) and
  `OpenMoshType`. Use those before writing a new control; no borders, no Material defaults.
- Colors have jobs: mint is live or selected, lilac is random, a light pill keeps the work.
- Colors coming apart (`SplitText`, the shutter's ring, a slider's edge) mean something is
  moving under the finger. Don't use it on things at rest.
- In the feed the look's own actions (Save, Tweak) sit by the shutter, the picture's tools (Flip,
  Mask, Audio, the roll's count) on the rail, and places to go at the top.
- The home screen is still on purpose: the name, the choices (`SourceRows`, also the feed's source
  sheet) and the account. It once played moshes behind them; the renderer rests there now.

## Tweak view

- The picture keeps the feed's gestures (tap hides the controls, hold shows the original), so
  only Done and Back leave. The feed's rail stays in the feed.
- A row is its own slider: slide it, tap to open the effect, hold to reorder. While one moves,
  everything else clears off the picture.
- `TweakState` holds the chain and its undo; one gesture is one step. It hands the chain on at
  every tick but marks only the finished edit as settled, and only those are written to disk.
- A slider's tick must not recompose rows or the activity: what changes is read while drawing
  (`SliderRow`'s lambdas) and the chain goes to the renderer through `liveChain`.
- `EffectParams` ports the web's `visibleWhen` rules by hand; a test fails on a new one.

## Photos

- A `MoshPhoto` keeps the photo as it came next to its `PhotoFraming` (ratio, turn, mirror, cut), so
  a crop can always be reopened and undone. The feed only ever gets `shown`. A new framing finds the
  photo's subjects again.
- Going back out of the crop keeps it, the same as Done; only its × throws it away.
- Going home with a photo open always asks first (`DiscardDialog`), since nothing of it is stored. The
  live camera has nothing to lose, so it doesn't ask.
- Stack presses the look on screen into the photo, so the next one goes on top. Subjects are still
  found on `clean`, the photo without any look in it, and `stack` keeps what's underneath to go back to.
- Over a still photo the shutter is a "Save photo" pill that saves at once: nothing is left to shoot.

## Subjects

- Everything about the mask is in one panel over the picture (`MaskView`), behind the Mask tool:
  which part is moshed, what to find, which subjects. Nothing of it floats over the feed.
- "Anything" subjects on a photo come from ML Kit, plus whatever the user draws over. ML Kit takes
  no hints, so drawings go through the bundled MagicTouch model (`MagicTouch`, LiteRT, offline).
  People and the live camera stay on ML Kit alone.
- A photo is checked for people on the side, and People is only offered where there are some. The
  user's choice of People is kept for the next photo that has any.
- `DrawnSubjectFinder` reads the drawing first: a line means the whole object under it, a painted
  or circled area can be a part of one. Where the model finds nothing the paint itself is the
  subject, so a drawing never fails. MagicTouch wants thin hints; fat ones bleed.
- `SubjectPicks` holds a photo's subjects, what's picked and the undo. A part drawn out of a picked
  subject takes its place in the selection. A tap toggles a subject, its × deletes it;
  `placeMarks` keeps the ×s clear of the badges and the panels.
- The mask's Soft edge (`SoftEdge`) runs from -100 to 100 and fades one way at a time, by distance
  from the subject's edge: above zero outwards, below zero inwards. Don't blur the mask instead: that
  goes both ways at once.

## Accounts and shared presets

- Firebase project `openomosh` (the typo is permanent), on the free Spark plan with no card, so no
  Cloud Functions or Storage. What a server would check is in `firebase/firestore.rules`, and a
  rules change needs its test. `google-services.json` holds no secrets and is committed.
- An account is optional: only backup, going public and reporting ask for one. Google sign-in only.
- Presets are private until switched. The switch is a write of its own that has to reach the server;
  a sync never changes who sees a preset, it only learns it from the account (`PresetSync`).
- Writes go through transactions, which fail offline. A plain Firestore write would wait and go
  through later, after the user was told it hadn't.
- A copy of someone else's preset keeps their nickname as `author` and can't be made public.
- Shared presets are untrusted: `Preset.runsWhole` skips ones too long or made for a newer app.
- Blocks and reported presets are kept on the phone, so they work without an account.
- Reports land in the `reports` collection, read in the Firebase console. To take a preset down, set
  its `takenDown` to true and `public` to false; to close an account, disable it in Authentication.
- `firebase-tools` stays on 15 while the build uses JDK 21: 16 needs 25.
- Before the first release: App Check with Play Integrity, the release key's fingerprints in
  Firebase, a privacy policy, terms, an account deletion page on the site, and the README's and
  About page's "no account" lines.

## Conventions

- Tabs, like the web code (`.editorconfig`).
- `applicationId` is `com.openmosh.app`. It can never change once the app is on Play.
- `version.txt` is release-please's; `versionCode` is derived from it in
  `app/build.gradle.kts`. Never edit either by hand.

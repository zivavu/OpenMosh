This file provides guidance to Claude Code (claude.ai/code) when working with code in this
repository.

## Memory

I work on this repo from several devices and agents, so this file is the only memory. Don't write
to or rely on a tool's own memory store (Claude's `memory/` directory and the like). When a
decision should outlast the session, add a line or two here, in the section it belongs to.

## Commands

```bash
bun install        # Install dependencies
bun dev            # Start dev server (Vite)
bun run build      # Production build
bun preview        # Preview production build
bun check          # TypeScript + Svelte type-check (svelte-check + tsc)
bun test           # Unit suite (bun:test)
bun run test:e2e   # Playwright suite under tests/e2e (`bunx playwright install chromium firefox` once)
```

Unit tests sit next to what they cover as `*.test.ts` and cover pure logic only. A
preload (`src/lib/testing/svelte-runes.ts`) compiles `.svelte.ts` modules, so their runes
run under bun; `$effect` still needs a component or an `$effect.root`.

Keep the local Bun on the version `.github/workflows/ci.yml` pins (`bun --version`). Older Bun
can't `structuredClone` a Blob, so the storage tests fail locally while CI passes.

## Verification

I test changes by hand in my own dev server. Driving the app in a browser (the `/verify` skill's
harness, ad-hoc Playwright scripts) is fine whenever it helps: diagnosing a bug, measuring
performance, checking a change works. Run it on its own port, never against my dev server.
Screenshots eat context fast, so take one or two at the end, not one per edit.

While working, run only the e2e specs a change touches (`bunx playwright test <spec>
--project=chromium`). CI runs the full suite on the PR. The
`preview` project (`tests/e2e/preview.spec.ts`) checks the production build under
`vite preview`; it builds into `dist-e2e` first, and only when a run includes it.
Outside CI a run reuses whatever already serves its port, so when my dev server is up on
5173, run with `E2E_PORT=5183`.

## Key Conventions

- Svelte 5 runes only — use `$state`, `$derived`, `$effect`, `$props`, `$bindable`; use `mount()`
  not `new App()`; use `$state.snapshot()` when you need a plain object copy.
- Package manager: **bun** — always use `bun`, not `npm` or `yarn`.
- No GIF export: it was intentionally removed; do not re-add it. (GIF files are supported as _input_; they animate.)
- MP4 export is H.264 + AAC. Where the browser has no AAC encoder (Chrome on Linux),
  `@mediabunny/aac-encoder` is lazy-loaded; keep it on the same version as `mediabunny`.
- When adding a new effect: give it a file in `src/lib/effects/catalog/` exporting its
  `definition` and its GLSL `shader` (set `animated: true` if it uses `u_time` for
  animation — `ANIMATED_EFFECTS` is derived automatically, no separate registration needed;
  shared GLSL and uniform setters are in `gl/shader-lib.ts`), list it in `catalog/index.ts`
  where it should sit in the effects panel, and give it a stage, family and amount param in
  `src/lib/effects/curation.ts` (the Curated mosh style needs it; a test fails without it)
  unless it's `moshable: false`.
- Write user-facing UI copy (hints, tooltips, toasts, empty states) through the `/humanizer`
  skill, the same as changelog text.
- Parsers of dropped files (`media/gif.ts`, `mesh/*`) run on the main thread over untrusted
  bytes: bound every loop and size every allocation by the bytes actually there, never by a
  count the file states. A hang can't be caught; each parser has a crafted-input test.
- `draco3d` is pinned at exactly 1.5.7: 1.5.8's decoder no longer exposes `HEAPU8`, which
  `mesh/glb-unpack.ts` reads Draco output through. The Draco test in `glb-unpack.test.ts`
  fails on a version that drops it.
- The renderer runs `u_time` at an effect's rate param (`rateParam`, default `speed`), so a
  shader must never multiply by that param again (a test holds it); `rateExponent` keeps
  the feel of one that once did.
- Never gate motion on `prefers-reduced-motion`. Windows ships with animations off by default, so
  honoring it flattened every animation, glitch effects included.
- PhotoMosh's code is proprietary: match its effects by how they look and behave, never by
  transcribing its source.

## Architecture decisions

- The editor mode (`#editor`) is still called `sequence` in code on purpose: storage keys,
  `SessionMode` and the `lastMode` setting use that word, and renaming them would orphan saved
  projects. `#sequence` still routes to the editor.
- Single, sequence and slideshow modes never share a per-track storage key.
- The editor has no primary source and no segment lane. The base is blank, media layers are the
  picture and FX lanes run on top. Don't bring back a base-media or gapless-segment concept;
  `legacy-segments.ts` converts old saves on load. The slideshow's `TimelineSegments` still uses
  the segment modules.
- A saved timeline is read through `readSeqEntry` (`lib/editor/seq-entry.ts`). Each past format
  has a fixture in `lib/editor/fixtures/seq-entry/`, built with that version's own code. Bumping
  `SEQ_ENTRY_VERSION` adds a fixture; never regenerate an old one.
- A project file (`.openmosh`) is a stored zip: `project.json` plus the pool, songs and fonts.
  It has its own `PROJECT_VERSION` in `lib/project-file/manifest.ts`, separate from
  `SEQ_ENTRY_VERSION`; a change to either gets a fixture. The zip writer and reader
  (`lib/project-file/zip.ts`) have no dependency and store entries rather than deflating them,
  so an archive is built from the media blobs without copying them through memory.
  Since `PROJECT_VERSION` 2 a file carries a `mode`: single and slideshow edits ride as
  their session state plus a single edit's timeline, and import as a fresh `p:` session.
  Each mode has its own extension (`PROJECT_EXTENSIONS`; the editor kept `.openmosh`). A
  file opens in the mode its manifest names, wherever it's dropped or picked, in place of
  any edit that's open.
- A backup (`.openmosh-backup`, `lib/backup/backup.ts`) is the same stored zip holding every
  IndexedDB record and the `openmosh*` localStorage keys, with its own `BACKUP_VERSION`.
  Loading one merges: records keep their ids and replace same-keyed ones; proxies stay out.
- Locked effects and Masks in use survive a preset Fill or update, the same as a mosh. A Clear
  keeps only locked effects and resets Masks too, on purpose.
- Chain-clip behavior (fill/mosh/clear/static/auto) lives once in `lib/editor/chain-clip.ts`;
  `media/chain.ts` and `fx-lanes.ts` are thin wrappers. New chain-editing paths go through
  `chain-fanout.ts`, or a multi-selection edits only the primary clip. An auto clip rolls a
  fresh mosh per tick and runs its own chain, freely editable, after it; saves before
  `SEQ_ENTRY_VERSION` 4 keep only their held effects on load.
- Undo: `createSnapshotHistory` stores the state _before_ each change. Push before mutating, pass
  the live state to `undo`/`redo`, and keep a coalesce key for one gesture only. Ctrl+Z goes to
  the stack with the newest edit, not the selected one.
  A clip's roll or arrow step is an edit on its lane's stack, so Ctrl+Z takes it back first;
  arrow steps in quick succession (a held arrow) are one step, and a held arrow steps at most
  once a frame. A clip's roll keeps its effects' instance ids, or the panel rebuilds every row;
  single mode's own chain keeps ←/→ on the mosh history apart from Ctrl+Z. An undo never brings
  back an effect the user hid. Removing pool media is undoable: the stack keeps the file.
  Edit media's crop, key and erase land on the pool's stack as one step when it closes; its own
  undo covers the steps inside.
- Preview and export share the "what's on screen at time t" resolvers; only sampler management
  (decoder keys, LRU cap, latch) is duplicated. Keep both sides feeding the same source times.
- Source edits (crop, chroma key, erase) are keyed on the source's own media time, not timeline
  time, and are sampled inside `GlRenderer`. An erase key holds a complete shape, like
  rotoscoping, and doesn't add to earlier keys. I chose that over cumulative erasing.
- Removing a still background is a source edit (Edit media's Motion tool, `SourceEdit.still`), not
  an effect: a plate (per pixel, the colour seen most often across ~40 frames,
  `media/still-plate.ts`) is built once and each frame is cut against it on the GPU
  (`gl/plate-matte.ts`). Per-pixel statistics can't tell a subject that rarely leaves a spot
  from the wall behind it, so the fix is the brush, kept predictable on purpose: Remove copies
  the frame on screen into the plate, Keep clears the plate's alpha so the spot is never cut.
  I tried guessing what lies behind the subject instead; wrong guesses cut holes elsewhere.
  The Motion Mask effect stays the live glitch it is.
  An image has no motion, so the same tool (Cutout) guesses its plate from the border
  (`media/edge-plate.ts`): border runs coloured like the longest seed it, it grows inward
  only while it stays close to a smooth guess, and the subject is filled in from around
  it. The plate stays smooth, never the image's own pixels, so Range decides the cut;
  images get a tighter default and scale, and no Find again or Show: the guess never
  changes and the plate is only a blur. Kept cautious on purpose. No ML model, by choice.
- A slideshow doesn't need a song. Without one it runs on its export duration (render
  settings) as its length and a hand-set BPM; its cuts are kept apart from each song's.
- A saved slideshow enters the editor frozen into a cut list (`media/cut-list.ts`): a pool
  file holding its beat times and slide ids, with the slides pooled but hidden. The editor
  never runs slideshow code while playing, and a slideshow clip's auto mosh rolls on the
  slideshow's own cuts, never on the editor's BPM. Update from slideshow freezes it again.
- A saved single edit enters the editor (`editor/single-source.ts`) as its file in the pool and
  one static clip holding its chain, with its song on an audio lane; its FX and text lanes stay
  behind. The clip's `single` link lets Update from single edit pull the chain in again.
- Every mode's library drawer lists that mode's saved projects only (`lib/editor/recent-edits.ts`,
  shared with the upload screen's Recent list).
- Editor sound goes through the `lib/mix/` mixer; single mode and slideshow stay on
  `AudioManager`.
- The audio-link tick writes linked params every frame. The panel reads them through
  `linkedValue` (`audio/link-display.svelte.ts`) at 60 fps, and not at all while the row is
  off screen (`actions/on-screen.ts`). Nothing else reactive (visibility, preset keys) reads
  a linked value, or it reruns at the display's refresh rate.
- Anything that reads a media layer's texture goes through `mediaLayerSides()`: transitions give
  each lane two textures.
- 3D models (`lib/mesh/`) are editor-only and stay live meshes, drawn every frame by
  `MeshPass` inside `GlRenderer`. A model clip's 3D Transforms become its camera and run first,
  wherever they sit in the chain; `mesh/camera.ts` mirrors the shader, and a test holds them
  together. No baked turntable clips. Animated GLB/FBX are skinned on the GPU from a bone
  texture; the pose comes from the clip's `sourceTime` and loops. FBX textures must be embedded.
  The unit-sphere fit is folded into the bone matrices and sampled across the whole clip.
  A model's layer box is its own footprint, not the frame: the front view fits the frame like an
  image, and turning or zooming resizes the box around it at that scale (`modelFootprint`).
- Generated gradient, plasma and rings images are live in the editor (`generators/live.ts`):
  the pool keeps the PNG with its spec, and `GlRenderer` redraws it each frame on a media
  lane. A clip's settings for it are a locked, hidden effect (`gen-*`) in its chain, never
  run as a pass, so links, keys, groups and undo come for free. Until the first edit the
  panel shows one made from the spec, and the renderer draws the spec as generated. Presets
  leave it out. Single mode draws a live source onto the source texture from its main
  chain's `gen-*` effect (`setLiveSource`). Cut-list slides and slideshow mode stay on the PNG.
  The preview draws them at 1×, or lighter with the "Optimize live generators" setting
  (half size for soft kinds), and redraws them at most 60 times a second; export and saved
  frames supersample them 2× and draw every frame (`generatorQuality`, `capGeneratorRate`).
- The upload demo is one layer: a fresh mixed batch from the image generators
  (`lib/demo/demo-sources.ts`), each cut moshed with one rolled chain and blended into the next
  by a transition. They replaced hand-drawn canvas posters. I tried moshed 3D and layered 2D
  worlds instead and dropped both: too heavy, and off the app's vibe.
- Music-driven visuals hear what the audio links hear: the lanes with Drives on, through
  `renderDrive`. With no driving lane there's no picture. Arcs (`lab/music/arcs/`) shipped to the
  editor unreleased and came back out: I didn't like its look. It stays in the lab only.
- Area masking is the Mask effect (`effects/catalog/mask.ts`), not a per-effect toggle. It
  limits the effects above it, back to the previous Mask or the top of its own chain (an FX
  lane's chain too), and blends the rest back to how that scope began. Moshes and rolls
  never touch a Mask; a Clear resets it. Presets keep its painting and image. On a media clip it paints in the
  layer's box.
- Keyframes (`lib/keyframes.ts`): an effect slider's keys (`EffectInstance.keys`) count
  seconds from its clip's start and travel with the clip. A split or a start trim (shared
  edges too) shifts them so they hold their timeline place, like the media under it
  (`chainClipAnchor`); keys before 0 stay saved, hidden. A media layer's placement keys (`MediaLane.keys`)
  belong to the lane, in timeline seconds, shared by every clip on it. Resolvers sample keys
  into copies and never write state, since they run inside `$derived`. A roll drops the keys
  of what it rolls (Lock keeps them), presets keep them, and a param is keyed,
  grouped, cycled or audio-linked, never two at once. Grouped settings (`lib/key-groups.ts`)
  follow one 0..1 curve, each in its own range. Every member carries the curve, so a
  chain or lane stays whole when copied; edits write it to all of them.
- Cycles (`effects/cycle.ts`): a slider runs a wave of its own length, 1/8 beat to 16 bars,
  on the project's BPM (120 without one). There is no project-wide cycle setting; I took
  it out because it rescaled every wave unseen. Its value is a pure function of
  timeline time, never clip time, so every clip stays in phase across cuts; lengths are
  powers of two so all waves restart together. Random shapes are seeded per link, so a
  copy runs the same pattern. Lanes sample cycles in `chainAtKeyTime`; single mode's main
  chain at draw (`GlCanvas`) and in the export (`cycleClock` option). Editor and single
  mode only: the slideshow never runs them, so its export doesn't either. A mosh drops
  them like keys; rolling one effect keeps them with a fresh range, like audio links.
- Ctrl/Cmd+drag moves anything at a tenth of the pointer's speed. `lib/fine-range.ts` does it
  for every range input app-wide; a new drag reads its pointer through `FinePointer`
  (`lib/fine-drag.ts`). Ctrl+click on a clip still splits it, on release.
- Code-split only what sits behind an `{#if}` that starts false, via `lib/lazy.ts`. Inline
  controls stay eager.
- `Editor.svelte` wires; editor logic lives in `lib/editor/` as a class or factory taking a
  host object (`FxLaneState`, `ChainTimelineState` for text and media lanes, `LayerStack`,
  `createAudioLaneEdits`, …). New editor behavior goes into one of those or a new one, not
  into the component.
- The site is `openmosh.com`; `www` redirects to it. Never switch those around: each address
  keeps its own saves. `open-mosh.vercel.app` keeps serving the app with a moved notice
  (`lib/site.ts`) and is never redirected, since early users' projects are stored there.
  The notice downloads a full backup to load on `openmosh.com`; in dev, `?old-host` shows it.
- `/about` (`about/index.html`) is plain HTML, so crawlers read it without running JS; the app
  stays hash-routed on `/`. A new static page goes in `PAGES` in `vite.config.ts`, the build
  inputs and `public/sitemap.xml`. A test holds the effect count in it and the README.
- App-wide preferences live in the Settings modal (top bar) and `lib/ui-prefs.svelte.ts`. Number
  inputs swap `RangeSlider` and `DualRangeSlider` for a typed `ValueField` that commits on
  Enter or blur, in the units the row's read-out shows (`display`, `lib/value-field.ts`); a new
  slider with a converted read-out needs a `display`. Seek bars and the transport and lane
  volume sliders stay sliders. High contrast only overrides color tokens on
  `html[data-contrast]`, so new UI should use the tokens.
- Chrome never grants `navigator.storage.persist()` on `localhost`, and code can't fix that. Use
  `127.0.0.1`.

## Android app

- `android/` is a native app (Kotlin, Compose, GLES 3), Android only for now, with its own UI.
  It shares the effect catalog with the web app and nothing else, through
  `bun run export:android-fx`. Its own guide is `android/AGENTS.md`.
- One repo on purpose: shared shaders, one place for stars and issues.

## Releases

Releases are cut by [release-please](https://github.com/googleapis/release-please)
(`.github/workflows/release.yml`). Every merge to `main` updates an open "chore(main): release"
PR that bumps `version` in `package.json` and writes the new `CHANGELOG.md` section from the commit
messages merged since the last release. Merging that PR is the release: it tags
`vX.Y.Z`, publishes the GitHub Release and moves the `production` branch to the tag, which is
what Vercel serves. `main` itself only deploys as a Vercel preview.

- The Android app releases on its own: a separate "release android" PR bumps
  `android/version.txt`, writes `android/CHANGELOG.md` and tags `android-vX.Y.Z`. Commits that
  only touch `android/` stay out of the web changelog, an Android release never moves
  `production`, and Vercel skips builds where only `android/` changed
  (`scripts/vercel-ignore.sh`). Uploading to Play is by hand for now.

- Never bump the version or edit `CHANGELOG.md` by hand; tidy the release PR's changelog instead.
  release-please rebuilds its PR only when the notes change, so a tidy means: `git fetch origin`
  first, rebuild the branch on current `main` as one commit, force-push it, and edit the PR body
  too, since the body is what becomes the GitHub Release notes. Do it after everything else for
  the release has merged; a later merge can overwrite it.
- A tidy also opens the release's section with a short summary: a paragraph of what users
  will notice, then one on what happens to saved projects. Below it, related lines merge
  into one, their links in one parenthesis, comma-separated.
- Skip the saved-projects paragraph when nothing happens to them. Never write "Saved projects
  open as before, and nothing they store has changed" or any stand-in for it.
- Keep the commit (and PR) links release-please puts after each changelog line. 0.9.2 went out
  without them only because its lines all came from one override on a single commit.
- Run changelog text through the `/humanizer` skill before it goes in: the release PR's
  changelog, release notes, and `feat`/`fix`/`perf` commit messages, since those become
  changelog lines.
- Versioning: every release is a patch bump (1.0.1, 1.0.2, …), even when saved data changes shape;
  `"versioning": "always-bump-patch"` in `release-please-config.json` holds it. Never use `!` or
  `BREAKING CHANGE` anyway; say what happens to old projects in the commit message or the release
  PR's changelog instead. A different version (as 1.0.0 was) is set by hand on the release PR:
  its title, body, `package.json`, the manifest and `CHANGELOG.md`.
- Keep the README current in the PR that changes it: the effect count under "How to use it" and
  any credits a port owes.
- I merge release PRs. When a batch of work has landed, ask me whether it's time for one.
- Rolling back: Vercel's Instant Rollback, or `git push -f origin vX.Y.Z^{commit}:production`.

## Comments

- When adding comments - keep them very consise, or even better - write the code so descriptive that they are not needed.

## Git

- Never commit to `main`; it only takes PRs. A hook in `.githooks/pre-commit` refuses it
  locally; installing with bun sets `core.hooksPath` to it. PRs are rebase-merged (squash is
  off), so every commit on a branch lands on `main` as-is and becomes its own changelog line.
- Work goes on a batch branch, `batch/<slug>` (`batch/editor-polish`), from an up-to-date `main`:
  one branch collects several tasks. Keep adding to the batch branch until its
  PR is opened; after that, start the next batch from it (or from `main` once it has merged) and
  rebase onto `main` before that batch's PR.
- Commit step by step, not one big commit per task: each step (a model, the logic on it, the UI,
  the wiring) is its own commit that builds and passes its tests alone. Only the step a user
  would notice is `feat`/`fix`/`perf`; the steps under it are `refactor`, `build` and the like,
  so a task still makes one changelog line.
- Commit each completed step automatically once its checks pass rather than waiting to be asked;
  follow-up tweaks amend or fixup the step they belong to.
- A tweak to a change already committed on the branch is part of that commit: amend it, or fold it
  in with a fixup and an autosquash rebase. `main` should never see "fix the thing from before".
- Stage files by name, never `git commit -a` or `git add .`, and check
  `git diff --cached --name-only` before every commit: the tree often holds my own unrelated work
  in progress, and it may already be staged.
- Other agents often work in the same checkout at once. Never run anything that rewrites the
  working tree (`git reset --hard`, `git checkout -- <path>`, `git stash`, `git clean`) there:
  it throws away their uncommitted work. Drop a commit with `git rebase --onto` or a fixup
  instead.
- Don't open a `git worktree` unless I ask for one. I work on one feature at a time, so just
  switch to a branch in this checkout.
- Commit messages are conventional commits, ultra short, with the subject capitalized:
  `feat: Lock effects through moshes`. No body and no "Co-Authored-By" trailer. `feat`, `fix`
  and `perf` subjects are changelog lines, so write them for users. CI checks every subject.
- Types: `feat` (something a user can do or see), `fix`, `perf` reach the changelog;
  `refactor`, `test`, `docs`, `ci`, `build`, `chore`, `style` don't.
- Don't push after every commit: each push is a Vercel preview build and a CI run. Push when I
  ask, when a PR is due, or at the end of a session so the work is backed up.
- CI runs `bun run check`, `bun run format:check`, `bun run test`, `bun run build` and
  `bun run test:e2e` on every PR, so don't run them all locally before opening one. Run a
  check only when the branch gives reason to doubt it and nothing since has settled it, such
  as a rebase that resolved conflicts (`bun run format` fixes formatting). A `main` ruleset
  requires `check`, `e2e` and `conventional` to pass, so a red e2e blocks the merge; when a
  behavior change breaks a spec, update the spec in the same commit, and fix what CI flags on
  the PR. CI runs on PRs only (release PRs skip it), and the ruleset requires a PR to be up to
  date with `main`, so what merges is exactly what was tested.
- Don't open a PR until I ask for one: I test by hand first. Then rebase the branch on current
  `main`, push, and open it with `gh pr create`. The title just names the batch; the body lists
  the commits in a few lines, each starting with its short hash
  (`git log --reverse --format='%h %s' origin/main..HEAD`). I merge PRs, not you. Afterwards
  switch to `main`, pull, and delete the local branch.
- `gh pr edit` fails on this repo; edit PR bodies with
  `gh api -X PATCH repos/zivavu/OpenMosh/pulls/N -f body=...`.
- No "🤖 Generated with [Claude Code]" line (or any other attribution) in PR bodies, commits,
  release notes or anywhere else.

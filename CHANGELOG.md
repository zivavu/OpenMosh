# Changelog

## [1.0.14](https://github.com/zivavu/OpenMosh/compare/v1.0.13...v1.0.14) (2026-12-25)


### Added

* Cast a picture in metal with Liquid Chrome ([a08c282](https://github.com/zivavu/OpenMosh/commit/a08c28256bc15366f2d0c08ef1f0c997798d5d3d))
* Cover a picture in rainbow foil with Holo Foil ([0ff8d61](https://github.com/zivavu/OpenMosh/commit/0ff8d61e4ead619402a7363fe9013056e9868bc1))
* Crack a picture and mend it in gold with Kintsugi ([d2c3075](https://github.com/zivavu/OpenMosh/commit/d2c3075b2503b7edd9594cd3ef0a4a9fcd228377))
* Crush calm areas into blocks with Quad Crush ([d83a646](https://github.com/zivavu/OpenMosh/commit/d83a646e703d716d634d48308508bda971641475))
* Cut a picture into mismatched prints with Patchwork ([49cf894](https://github.com/zivavu/OpenMosh/commit/49cf8946f0b60baa5705dfd05b5cad5f86586300))
* Draw a picture in crossing lines with Moiré ([b245697](https://github.com/zivavu/OpenMosh/commit/b2456977591a45ddd6f4abc969ce5789c5876979))
* Draw a picture in etched lines with Engraving ([796a4fb](https://github.com/zivavu/OpenMosh/commit/796a4fb7a71d5a313f33fb8188b454ccaa1aee65))
* Give Erase the same brush ring and controls as Cutout ([71e984d](https://github.com/zivavu/OpenMosh/commit/71e984d6fb12ecf061c80c43d0d4c6e804a230c8))
* Glow a picture in soft gradients with Aura ([cd1f3ad](https://github.com/zivavu/OpenMosh/commit/cd1f3ad3c1d3412e678e9e3c4f6f757c6ef3e65b))
* Paint along a picture's contours with Brushwork ([a641d87](https://github.com/zivavu/OpenMosh/commit/a641d87e087878735a3459536ca802ab9ada4385))
* Pick colors from the picture with a pipette ([853bcc2](https://github.com/zivavu/OpenMosh/commit/853bcc2b5051b78f7cf1ab71ad3933da552842ff))
* Plot a picture as stacked traces with Ridgelines ([30cf3c3](https://github.com/zivavu/OpenMosh/commit/30cf3c300f874fe1954d7b8d05d70e5efe6570ca))
* Reduce a picture to a few colors with Dither ([5802007](https://github.com/zivavu/OpenMosh/commit/5802007eed937ae5af262a6b58720f46b0d90366))
* Scroll the lane list while dragging a lane past its edge ([2046853](https://github.com/zivavu/OpenMosh/commit/204685351ebcc216968ab0be67dfd1db81a28762))
* Split highlights into rainbows with Prism Flare ([d4b19cc](https://github.com/zivavu/OpenMosh/commit/d4b19cc6eacc0e7ff20502a8f9b56193b2a47082))
* Stretch a net of triangles over a picture with Wire Mesh ([a180032](https://github.com/zivavu/OpenMosh/commit/a180032abaefc8f34c257c7322bb540eccfa63b9))


### Fixed

* Fit a cropped layer's selection box to its crop ([6d27998](https://github.com/zivavu/OpenMosh/commit/6d2799868f22abe1a8e44049cd77f8e74c462370))
* Keep an export's time left from jumping on slower devices ([2184f8b](https://github.com/zivavu/OpenMosh/commit/2184f8ba674e879f97ab56b004b6c97a2cd7e056))

## [1.0.13](https://github.com/zivavu/OpenMosh/compare/v1.0.12...v1.0.13) (2026-12-17)

Ctrl+V onto selected clips gives them the copied clip's effects, fades and volume, on any kind of lane and across kinds, and each clip keeps its own media, words or sound. Slideshows have a Style setting, Curated or Random, that every roll follows. Shift-click picks a range of clips even when it lands on a clip's edge. Exports can be cancelled from the first moment. A slideshow export retries a slide that fails to load, where before that slide stayed blank for the rest of the video. The upload screen recovers when the browser drops its graphics context, which used to show a shader error.

Slideshows saved before this version keep the style their mosh mode used: Smooth opens on Random, Random and Consistent on Curated.


### Added

* Paste a clip's effects and fades onto clips on any lane ([9fd3ba8](https://github.com/zivavu/OpenMosh/commit/9fd3ba83ce112fba7efcfa7e44a3b6a77d4774d9))
* Pick a Curated or Random style for slideshow moshes ([215367f](https://github.com/zivavu/OpenMosh/commit/215367f5dc3532f20a066269ff716c8b22d9279f))


### Fixed

* Cancel an export before it reaches 15% ([0002b50](https://github.com/zivavu/OpenMosh/commit/0002b50c03ed12eae7d6421b52bec063f4c530e3))
* Recover from a lost WebGL context on the upload screen ([74eaf4f](https://github.com/zivavu/OpenMosh/commit/74eaf4f7bf3048e4d40dd0adc731f2a12d891826))
* Retry slides that fail to load during a slideshow export ([b0725d3](https://github.com/zivavu/OpenMosh/commit/b0725d3b3a83234727836800363f92e95e4ab2c4))
* Shift-click a clip's edge to extend the selection ([fcf44d7](https://github.com/zivavu/OpenMosh/commit/fcf44d7ee1fc963a8fe86db60f32e67881a851aa))

## [1.0.12](https://github.com/zivavu/OpenMosh/compare/v1.0.11...v1.0.12) (2026-12-16)

Edit media's Motion tool works on images now, under the name Cutout. It guesses the background from the colors along the image's edges and cuts it away; where it guesses wrong, the same Remove and Keep brush fixes the spot. Generate takes any batch size you type, up to 256. Keys on beat shows only once the timeline has keys, and Escape closes Settings and Add a project. Startup downloads less, and the editor, slideshows, effects, generators and exports all do less work. Previews stay smooth in fullscreen, with layered fast slideshows, and with hundreds of slideshow images on fast cuts.

Each project now remembers its output format (PNG, JPG or video), and project files carry it too. Projects saved before this version open on the default format until you pick one.


### Added

* Remove the background from images with Edit media's Cutout tool ([337c4cb](https://github.com/zivavu/OpenMosh/commit/337c4cbc643dae9a9fd5661a853efb1c97c6b45e), [d363afe](https://github.com/zivavu/OpenMosh/commit/d363afef8d292768bc6418612a0aaaa8af814738), [7ecba58](https://github.com/zivavu/OpenMosh/commit/7ecba580bfd3d8769f1b16b37656de722f66bed8))
* Show Keys on beat only once the timeline has keys ([3db1a7e](https://github.com/zivavu/OpenMosh/commit/3db1a7ec4ac874be960b0d4fd371664ce357fb31))
* Type any image count, up to 256, when generating a batch, and see each palette's full name ([8943d75](https://github.com/zivavu/OpenMosh/commit/8943d75f94efe870d7fcdb9d97ec5ef93db47a19), [7177e29](https://github.com/zivavu/OpenMosh/commit/7177e297679e935d508928010f1fd05e0d503b70))


### Fixed

* Close Settings and Add a project with Escape ([bc4dafb](https://github.com/zivavu/OpenMosh/commit/bc4dafb01f54c44e3a63933f8567c8713c76352c))
* Keep each project's output format after a reload ([7117aff](https://github.com/zivavu/OpenMosh/commit/7117aff5683bc74c870cc6c34b1f9cd7e2c80780))
* Show keyframe diamonds as bright as the buttons beside them ([f98cf4c](https://github.com/zivavu/OpenMosh/commit/f98cf4c09a19a8063e92c6e453bf5eecdff0a43d))
* Stop frozen effects jumping when moving or selecting layers in Chrome ([e97259f](https://github.com/zivavu/OpenMosh/commit/e97259f5c6108a3d9a9e1926b5bf38453cccdb4f))


### Faster

* Start up faster with a smaller first download ([e57291e](https://github.com/zivavu/OpenMosh/commit/e57291e61c0c9a89dd8366faf934a16ab7fa07f2))
* Keep editor previews smooth in fullscreen and with layered fast slideshows, and draw transitions, layer compositing, live generators and heavy effects faster, skipping passes that change nothing ([8866e4f](https://github.com/zivavu/OpenMosh/commit/8866e4fae3e041975f415d1230eeb88b8f28b8fa), [1a75cf1](https://github.com/zivavu/OpenMosh/commit/1a75cf1ba4c8700eb00754f33b48fd4ceab9b9ac), [a225585](https://github.com/zivavu/OpenMosh/commit/a2255853a7e9553fa8c7e1f1663c0579fbaea6fc), [9d6ae3b](https://github.com/zivavu/OpenMosh/commit/9d6ae3b0e66cc282cb481e294540263f44bb6d84))
* Edit, undo and animate text with less lag ([d19b487](https://github.com/zivavu/OpenMosh/commit/d19b4873489d7e0e3d4cefbe223d875898fa4878), [be8e8fe](https://github.com/zivavu/OpenMosh/commit/be8e8fef66243baa6f32dbca680f7c0a59041ff3))
* Generate images faster ([4bd472c](https://github.com/zivavu/OpenMosh/commit/4bd472cf7987b2695d2004b319fd2e96314a5625))
* Load, save and export slideshows faster, and keep their preview smooth with hundreds of images on fast cuts ([45d424a](https://github.com/zivavu/OpenMosh/commit/45d424aea5cdb131758cc65ef74e6f59a9a4ea55), [1b276f1](https://github.com/zivavu/OpenMosh/commit/1b276f18994e04f00d14d332aa73ef8823e4e771))
* Export faster, and analyze songs, decode video and run media tools quicker ([4081257](https://github.com/zivavu/OpenMosh/commit/4081257f0db5bb9827d81a37ed372a7a5cc46d15))

## [1.0.11](https://github.com/zivavu/OpenMosh/compare/v1.0.10...v1.0.11) (2026-12-09)

In the editor and single mode, effect sliders can cycle on the project's beat. Each runs a wave of its own length, from an eighth of a beat to 16 bars, and stays in step across cuts. Text clips move, scale, turn and fade with keys, cycles or the music, and their text can appear a word, letter or line at a time, across the clip or on the beat. There's a new Ink Fade effect that dissolves a layer's edges and an ink spill transition for layer clips, and WebM exports can keep a transparent background. The installed app opens files, and you can share photos and videos to it. In single mode, Stop freezes every effect, and the play button shows whenever something moves. Startup downloads less. Heavy effects, slider drags and timeline edits run lighter, 3D models load faster, exports use less memory, and autosave and song analysis are quicker.


### Added

* Add an Ink Fade effect that dissolves a layer's edges ([dd844d4](https://github.com/zivavu/OpenMosh/commit/dd844d4be51ed75916bcd22ac5aa36e7f741c11c))
* Add an ink spill transition for layer clips ([9922cf8](https://github.com/zivavu/OpenMosh/commit/9922cf8bf7c898b406d6fcbbff6d31a2fa2e0009))
* Call the Field group Generator in Generate ([3782bbd](https://github.com/zivavu/OpenMosh/commit/3782bbdda4fd36044472137a9cda8f129f682b64))
* Close the note above the effects in random and smooth slideshows ([d4fe33f](https://github.com/zivavu/OpenMosh/commit/d4fe33f87ab323858d00bb70c78f1dcd9d49119e))
* Cycle effect sliders on the project's beat, each wave from 1/8 beat to 16 bars long ([7301782](https://github.com/zivavu/OpenMosh/commit/73017825bdc4cea9feb35770f774c8081b88c038), [f771c69](https://github.com/zivavu/OpenMosh/commit/f771c69a58272e9fd9f8d3eb981fb36ffd0bc105), [fa44850](https://github.com/zivavu/OpenMosh/commit/fa44850e60265543d8375bb942da9d805d4ebd55))
* Export WebM with a transparent background ([b7803d1](https://github.com/zivavu/OpenMosh/commit/b7803d11d52c759b0a762efd70faf54a739c2657))
* Move, scale, turn and fade text clips with keys, cycles or the music, and reveal their text a word, letter or line at a time, across the clip or on the beat ([f19cad5](https://github.com/zivavu/OpenMosh/commit/f19cad56caf054d2cd7b6c5b3feab105a3edb6e6), [675a610](https://github.com/zivavu/OpenMosh/commit/675a6105f89847a62bb502ffb289bd19b8c8ae61))
* Open files with the installed app and share photos and videos to it ([2a52557](https://github.com/zivavu/OpenMosh/commit/2a52557423fbddd955a9853b2194d0bb5a04c95e))
* Open the library on the tab you last picked ([75b7172](https://github.com/zivavu/OpenMosh/commit/75b717262d409cd1a9bac521a3d0f62919e279df))
* Set the mosh tab's link band from All links ([d35e3ab](https://github.com/zivavu/OpenMosh/commit/d35e3ab3b9502758f95aaeee8bb269d262e541c4))
* Show the music link button as an icon ([2f52516](https://github.com/zivavu/OpenMosh/commit/2f525168eef6b7518bb265ee3d78bc359a5700d8))
* Show the play button in single mode whenever something moves, and freeze every effect on Stop ([6736e9f](https://github.com/zivavu/OpenMosh/commit/6736e9ff403c225e4043ecc1116b0ecd3827120f), [8824a56](https://github.com/zivavu/OpenMosh/commit/8824a569464e2e421f2597374e57569381e30bef))


### Fixed

* Hide Fold all once the text timeline is off ([de427a2](https://github.com/zivavu/OpenMosh/commit/de427a28d5fea40ab84337ec7ffe6d4440ffe498))
* Keep music links moving on keyed effects of layer clips ([01021e7](https://github.com/zivavu/OpenMosh/commit/01021e71dd5a376f356932858c7f213fc4b3dbaa))
* Remove the empty row under the slideshow timeline ([ecc943a](https://github.com/zivavu/OpenMosh/commit/ecc943ae6b0cc19e1573df453a01cf52cb58c0f8))
* Stop a held arrow key from freezing the editor ([1bafb1a](https://github.com/zivavu/OpenMosh/commit/1bafb1aa52bafc12f66212db63e9245977843ac4))
* Stop the mosh arrows from doubling a live generator ([a108cba](https://github.com/zivavu/OpenMosh/commit/a108cba43c5683fc861d43f92a9ebdeb86bf30d2))


### Faster

* Drag sliders, roll clips and edit the timeline with less lag, and lay out text overlays with less work ([e8b13c1](https://github.com/zivavu/OpenMosh/commit/e8b13c15943dda8b98e4c0c23c928574bbb6b00f), [735af05](https://github.com/zivavu/OpenMosh/commit/735af05a9aabae4556076fc43d138c2e440097a3), [99daddf](https://github.com/zivavu/OpenMosh/commit/99daddf5880173ccada6468ceecee3b3e37fc080))
* Draw frames with less overhead: heavy effects and gradients render faster, and the renderer no longer leaks GPU memory ([e0c2878](https://github.com/zivavu/OpenMosh/commit/e0c287875d09e0145fb6de36248bb0dc04b9888b), [de6c6d8](https://github.com/zivavu/OpenMosh/commit/de6c6d8731919ed345f09e68e6468cac452c9ece))
* Export with less memory, and decode video without polling ([c5e295c](https://github.com/zivavu/OpenMosh/commit/c5e295ca8936f85d2d6ab75d334039b977fbc548))
* Load 3D models faster and skin animated ones with less work ([916f518](https://github.com/zivavu/OpenMosh/commit/916f51854ac03df85eaaf1abd615033ccb2f3b54))
* Speed up autosave, song analysis and media tools ([6876a21](https://github.com/zivavu/OpenMosh/commit/6876a21ca681e8b53261d92910b239999c773e84))
* Start up faster with a smaller first download and offline cache, and warm shaders without holding up the page ([1d09750](https://github.com/zivavu/OpenMosh/commit/1d0975085e09f0e99eb60c69a30a301149a0a381), [907249a](https://github.com/zivavu/OpenMosh/commit/907249ae5afb2514b7cb6a173e8d16ed39dceabb))

## [1.0.10](https://github.com/zivavu/OpenMosh/compare/v1.0.9...v1.0.10) (2026-12-04)

Edit media has a fourth tool, Motion, that removes a video's still background. It works out the background from the video and cuts every frame against it, and where it gets a spot wrong, a brush fixes it: Remove counts what's under it as background, Keep makes sure it's never cut. Clips speed up to 8×. Generated images render several at a time and a batch can be stopped mid-render, and live generators preview at full quality again unless you turn on Optimize live generators in Settings. Projects reopen faster: the editor skips decoding media it has seen before, opens large videos on their preview copy and starts the preview as soon as the timeline's media is in. The Storage window shows a glitchy loader while it reads, and the upload screen's demo starts off in Firefox and its Stop button can be clicked.

A project reopens at the old speed one more time while the editor stores what it learns about its files. After that it opens faster.


### Added

* Preview live generators at full quality by default ([21cfbb8](https://github.com/zivavu/OpenMosh/commit/21cfbb81ec9d54f698d49643f13e3d2bbf328b11))
* Remove a video's still background in Edit media, and fix what it gets wrong with a Remove and Keep brush ([d07f8ed](https://github.com/zivavu/OpenMosh/commit/d07f8ed9f01d86b2548faa359818c0d22e5a6f71), [7faab9c](https://github.com/zivavu/OpenMosh/commit/7faab9ce6536e0a3e752ef28b4819650d22f762e), [c51ae1f](https://github.com/zivavu/OpenMosh/commit/c51ae1fecf88f5fd16d98593b4ab09a70e212cf3), [4e0ec2f](https://github.com/zivavu/OpenMosh/commit/4e0ec2f081ebe4425e1ddd2e1133a2046c0bbe1d), [071d5f1](https://github.com/zivavu/OpenMosh/commit/071d5f152e2033e190e1a6d25bfbd6a37828d65a), [cff631f](https://github.com/zivavu/OpenMosh/commit/cff631f01dcc38c6080e25bb3ab4d48fe0b6535f))
* Show a glitchy loader while Storage reads what's saved ([37b5686](https://github.com/zivavu/OpenMosh/commit/37b56865b680f09d86a0eb25ec4abe66e7249862))
* Speed clips up to 8× ([c4ab2be](https://github.com/zivavu/OpenMosh/commit/c4ab2be827816923987c45bcb2207607bef616c2))
* Stop a batch of generated images mid-render ([06e9a2a](https://github.com/zivavu/OpenMosh/commit/06e9a2ad5c9366e9cb8c8c4847e0e7ab7eb6c83a))


### Fixed

* Make the Stop button on the upload screen's demo clickable ([edb98c2](https://github.com/zivavu/OpenMosh/commit/edb98c2bfb5103e5e237b22e9817e049c44cf004))


### Faster

* Generate image batches several at a time ([a3af86a](https://github.com/zivavu/OpenMosh/commit/a3af86ac211f9a74a817c08967fc97cffceb2891))
* Reopen projects faster: read only their own media, skip decoding it and redrawing 3D model thumbnails, open large videos on their preview copy, and start the preview as soon as the timeline's media is in ([7c17e29](https://github.com/zivavu/OpenMosh/commit/7c17e2939db260b084de7260cdcf3d4f0a8a110d), [527fdec](https://github.com/zivavu/OpenMosh/commit/527fdecb55e081836da5a45be4907fb4cae5a58c), [67d9c0e](https://github.com/zivavu/OpenMosh/commit/67d9c0e9450f2c93232594d18f752404797bdcdb), [feb24d0](https://github.com/zivavu/OpenMosh/commit/feb24d017eb6251c6085f9421c3801aafb63e599), [750e568](https://github.com/zivavu/OpenMosh/commit/750e5680e1850fbd54e2c23aa634d6d10fc052df))
* Start the upload screen's demo off in Firefox ([04343d5](https://github.com/zivavu/OpenMosh/commit/04343d5839eaefc630fb89e04295ef1bb93528e5))

## [1.0.9](https://github.com/zivavu/OpenMosh/compare/v1.0.8...v1.0.9) (2026-12-04)

Generated gradients, plasma and rings are now live in the editor and single mode. You can edit their settings in place, link them to the music, keyframe them in the editor, or randomize their pattern and colors. Live generators preview lighter by default (Optimize live generators in Settings turns it off; exports and saved frames always use full quality), and live scatter gradients draw faster. During playback, music-linked sliders redraw at most 60 times a second and pause with spectrums when scrolled out of view, and music-linked tracking blocks glide instead of refitting every frame. The playhead moves without redrawing the page, the timeline clock updates 30 times a second, and the sidebar skips hover effects while scrolling. Reopening a project loads the editor alongside it, shows a glitchy loader until it's ready, and no longer jumps around while the layout settles.


### Added

* Edit and animate generated gradients, plasma and rings live in the editor and single mode, and randomize their pattern and colors ([eb3fdd5](https://github.com/zivavu/OpenMosh/commit/eb3fdd52e25c1cbc8c421f59a2dbaf8bd5426743), [6c02be5](https://github.com/zivavu/OpenMosh/commit/6c02be525acff1e2143683909cca46be3b520101), [99bf189](https://github.com/zivavu/OpenMosh/commit/99bf189a52587b8a67e2f5c71fbf91076f4cf7c6))
* Show a glitchy loader while a project reopens ([3aee836](https://github.com/zivavu/OpenMosh/commit/3aee836ce1b9e6a2f79c270a99689c6f7dc57284))


### Fixed

* Pan live generators by frame heights so linked pans stay smooth ([3a2af06](https://github.com/zivavu/OpenMosh/commit/3a2af06c25285fe84841e32e1886ba5f04d0ef98))
* Stop the editor jumping around while a project opens ([67926f6](https://github.com/zivavu/OpenMosh/commit/67926f6c0442d367d3da1ea06543f88d8460250a))


### Faster

* Let music-linked tracking blocks glide instead of refitting every frame ([5993bd7](https://github.com/zivavu/OpenMosh/commit/5993bd76f52e1b8964c72f0ef8c0e646b5e64905))
* Load the editor alongside the project it reopens ([a50a038](https://github.com/zivavu/OpenMosh/commit/a50a0380032b11df6d5b4fe1aade3de83acc00ce))
* Move the playing playhead without redrawing the page, and update the timeline clock 30 times a second ([35f80e1](https://github.com/zivavu/OpenMosh/commit/35f80e1aa799a5c2e1d82582adfa1d088084d29c), [0df4e80](https://github.com/zivavu/OpenMosh/commit/0df4e8019dc9fceff5400a6f4e4b34d68ed4c7dd))
* Preview live generators lighter, with a setting to turn it off, and speed up live scatter gradients ([ec460ae](https://github.com/zivavu/OpenMosh/commit/ec460ae695883aa7017b3d38d093698cfa72239b), [6c6e237](https://github.com/zivavu/OpenMosh/commit/6c6e2377c5f70370a5e8fcc01ac62129301d0439))
* Redraw music-linked sliders at most 60 times a second, pause linked sliders and spectrums scrolled out of view, and skip hover effects while scrolling the sidebar ([cd6464a](https://github.com/zivavu/OpenMosh/commit/cd6464ae3b8a7bf1fad3cfca056f38bb107a0cb5), [5454f2c](https://github.com/zivavu/OpenMosh/commit/5454f2cdb2b409545eab9bafc2c00cbabdaae1b1), [a6f424f](https://github.com/zivavu/OpenMosh/commit/a6f424f0b2cd3fbe60679cf96860b64ce62a8d79))

## [1.0.8](https://github.com/zivavu/OpenMosh/compare/v1.0.7...v1.0.8) (2026-12-02)

Clip fades in the editor can follow a curve: linear, smooth, fast or slow. Drag a number field sideways to change it or double-click it to reset it, and every effect slider marks its default and goes back to it in one click. Hold B to see the picture without effects. On the timeline, a clip shows its time and length while you drag or trim it, Esc mid-drag puts it back, \ fits the selected clips or the whole project in view, the arrow keys move the start marker between clip edges, and ? lists every shortcut. In a slideshow you can line the beat up by tapping or by typing an offset, halve or double the BPM, and snap cuts and clips to the beat. Its timeline shows the song's waveform and, while paused, the slide under the playhead, and you can paste images and videos into it. Exports take the project's name, show how long they have left (in the tab title too), and can be shared or copied from the toast once saved. A project file opens in its own mode wherever you drop it. Deleting a recent project or clearing every slideshow image can be undone, and a cleared slideshow stays cleared after a reload.


### Added

* Choose a curve for clip fades ([3f76356](https://github.com/zivavu/OpenMosh/commit/3f763563072b24adfb1ec6289a162ba1937b0907))
* Delete recent projects with an Undo toast instead of a confirm dialog ([489f791](https://github.com/zivavu/OpenMosh/commit/489f7910aa07d806a78a54462a773ab9fb51a2a1))
* Drag number fields sideways to change them, and double-click one to reset it ([5c3ad5a](https://github.com/zivavu/OpenMosh/commit/5c3ad5affd385d7cd1c09af57f42d5a8cf14220d), [2a15895](https://github.com/zivavu/OpenMosh/commit/2a158951d75f82b8f39b3e935349b486c65e2b02))
* Hold B to see the picture without effects ([0ae5c9a](https://github.com/zivavu/OpenMosh/commit/0ae5c9aac4b195c37249f4feb607d74dae669ae5))
* Line the slideshow's beat up by tapping or in a beat offset field, halve or double its BPM, and snap cuts and clips to the beat ([560a547](https://github.com/zivavu/OpenMosh/commit/560a547a53cb7d7754d3013728ce240b75539095), [099134c](https://github.com/zivavu/OpenMosh/commit/099134c022802ce618b3e1f0108913f2e8df780e), [005de59](https://github.com/zivavu/OpenMosh/commit/005de598e51d3401f89f5806cfc215a5382c3446))
* Mark each effect slider's default and reset it in one click ([4e7c7ad](https://github.com/zivavu/OpenMosh/commit/4e7c7adbd1ab7d3928b72c13d65fa9770c9fd7df))
* Name exported files after the project, show how long an export has left, and put its progress in the tab title ([0069d57](https://github.com/zivavu/OpenMosh/commit/0069d5783246fb05b8da1d176fe421c932ac8b4f), [383503a](https://github.com/zivavu/OpenMosh/commit/383503adbe2fe03740b6727c09bc219d43bb122d))
* Offer to share or copy an export from the saved toast, with Share for files up to 50 MB ([b410385](https://github.com/zivavu/OpenMosh/commit/b410385a430e260999c9f129cce30bf0b9d72291), [8467870](https://github.com/zivavu/OpenMosh/commit/84678701d26fe3339fd8e24f260934c34fbc43e6))
* Open a project file in its own mode wherever it's dropped ([f04aeda](https://github.com/zivavu/OpenMosh/commit/f04aeda66a751f907173f67c51dcc1b2cc642d19))
* Paste images and videos into a slideshow ([ff28b4d](https://github.com/zivavu/OpenMosh/commit/ff28b4d7d9d6182e2e23b66e010aa1a5392afdca))
* Press \ to fit the selected clips or the whole project in view, move the start marker between clip edges with the arrow keys, and press ? for shortcuts ([4ffe1b3](https://github.com/zivavu/OpenMosh/commit/4ffe1b3e7e55c6ea2105294df2baf610be47bbce), [08aa444](https://github.com/zivavu/OpenMosh/commit/08aa444091eff8ad9c5b4981a94a99c52bd0bade))
* Show a clip's time and length while dragging or trimming it, and press Esc mid-drag to put clips back ([5603032](https://github.com/zivavu/OpenMosh/commit/56030327f520620fe01bd7605a8144908f53f56b), [d82164f](https://github.com/zivavu/OpenMosh/commit/d82164ff17207a5685ef5c0c3274e3e72468311f))
* Show the song's waveform on the slideshow timeline, and the slide under the playhead while paused ([cb7b49c](https://github.com/zivavu/OpenMosh/commit/cb7b49c9d9c663b7f9a08dd6996b5069f3e6b25b), [fed985f](https://github.com/zivavu/OpenMosh/commit/fed985ffd364d27c757bdd4c1e3241b21c392243))


### Fixed

* Keep locked effects as they are when you step through earlier moshes ([72d0314](https://github.com/zivavu/OpenMosh/commit/72d03143d21297231ec552bc8192bb71c182d675))
* Save clearing all slideshow images and offer Undo ([cac56eb](https://github.com/zivavu/OpenMosh/commit/cac56eb7ae670dd3a696035bfffd75d180009945))
* Show whole-number effect settings without decimals ([f003943](https://github.com/zivavu/OpenMosh/commit/f003943132ae943f959e184bc5f707292da92a18))

## [1.0.7](https://github.com/zivavu/OpenMosh/compare/v1.0.6...v1.0.7) (2026-11-28)

Every effect row has a Reroll button that rolls fresh settings for that effect alone and switches it on. Bulge's center can sit anywhere in the frame. In the editor, selected audio clips open in the sidebar, where you can set their volume, looping, BPM source and Drives FX, and a media clip's timeline bar sets its fade in and fade out. Clear now resets Masks too, so only locked effects are left as they were. All hidden effects can come back in one click, and the upload screen's demo shows more effects. Grain no longer repeats in a pattern or slides across the picture, and the slideshow's Beat division setting works without a song.

Grain already in a project draws softer grains than before, so it looks a little different.


### Added

* Clear Masks along with the other effects ([68006b7](https://github.com/zivavu/OpenMosh/commit/68006b7c49962335fdfd59b2b79a073d3fbdc468))
* Edit audio clips in the sidebar, and fade media clips from the timeline bar ([5de73e4](https://github.com/zivavu/OpenMosh/commit/5de73e43f075c919c775569813cd4fd4b0048020), [17f889f](https://github.com/zivavu/OpenMosh/commit/17f889ff94767359845a109cf627e47a7829c54a))
* Move Bulge's center anywhere in the frame ([85b3366](https://github.com/zivavu/OpenMosh/commit/85b336603b3b931d660c17dca85df4c74b9f562e))
* Reroll any effect on its own ([8d0f280](https://github.com/zivavu/OpenMosh/commit/8d0f28008cda9be85df15810a4ad762b1b82e87e))
* Show more effects in the upload screen's demo ([eb56d6f](https://github.com/zivavu/OpenMosh/commit/eb56d6fc2bfcba9b6ef92cdee0d3a706ab30ea92))
* Unhide all hidden effects at once ([b91ac31](https://github.com/zivavu/OpenMosh/commit/b91ac31d45539494c807d6eeb552274d1bd909fd))


### Fixed

* Center the key grid spacing picker's text ([ec987bb](https://github.com/zivavu/OpenMosh/commit/ec987bb5beb24ae019a406a837a3176d437ab278))
* Keep the presets list open while you name a new preset ([0b571fd](https://github.com/zivavu/OpenMosh/commit/0b571fd893d214434855d8824fab3b7b36dacdd0))
* Make the slideshow's Beat division setting work without a song ([3556f23](https://github.com/zivavu/OpenMosh/commit/3556f230aa97c6bd7c9061632cdee6b2dfc6ec8b))
* Show whole effect names when the row isn't hovered, and keep effect rows the same height when their tools show ([d98083c](https://github.com/zivavu/OpenMosh/commit/d98083c9810f84856f99f901eabcbe0169548354), [92279d8](https://github.com/zivavu/OpenMosh/commit/92279d81400f941281210e9864034fc9a712ba2c))
* Stop Grain repeating in a pattern and sliding ([a229bdc](https://github.com/zivavu/OpenMosh/commit/a229bdcd85f527aa80bd4f4e9cee706469185dc5))
* Wrap long error messages inside their toast ([6ac12ac](https://github.com/zivavu/OpenMosh/commit/6ac12ac14f1bc1fa504a779e9f3eba4775e2288b))

## [1.0.6](https://github.com/zivavu/OpenMosh/compare/v1.0.5...v1.0.6) (2026-11-22)

Tracking has a second look, Blocks, which splits the picture into boxes that follow light, motion or detail and fills them with Invert, Heat, Hue Shift or Mix. The HUD look gets more controls: what its targets follow, brackets, a frame or a reticle around each one, links between them, text size and label type, a crosshair switch, and any color. Line width runs from 0 to 10, and there can be up to 16 targets. Dim text and the edges of buttons, toggles and fields are brighter across the app. Pasting a clip copy that spans several lanes now puts it back on all of them.

Tracking effects already in a project keep their settings and color, and take the defaults for the HUD's new controls, so they now draw links between targets. Set Links to 0 to drop them.


### Added

* Give Tracking a Blocks look, and give its HUD a choice of what to follow, brackets, a frame or a reticle, links, text size, labels, a crosshair switch, any color, up to 16 targets and lines from 0 to 10 wide ([c646289](https://github.com/zivavu/OpenMosh/commit/c6462893fe0d5d26f67c810e1c466b1efc369c16), [5786802](https://github.com/zivavu/OpenMosh/commit/5786802165551fe049eefcd8a3e67e652b985a14), [660629c](https://github.com/zivavu/OpenMosh/commit/660629c8b90eed6091bdfaf54b58b26d0302ab15))
* Brighten dim text and the edges of buttons, toggles and fields, and make the round buttons match ([c8e2782](https://github.com/zivavu/OpenMosh/commit/c8e2782f60857e0400e5457101f80395200e968c), [4cc6a67](https://github.com/zivavu/OpenMosh/commit/4cc6a6798666555f198908cb1a983d34638d047a))


### Fixed

* Paste multi-lane clip copies onto all their lanes ([a467f52](https://github.com/zivavu/OpenMosh/commit/a467f52ae22fecff74e23f481f998286c837c4a9))

## [1.0.5](https://github.com/zivavu/OpenMosh/compare/v1.0.4...v1.0.5) (2026-11-18)

The editor has keyframes. Effect sliders can change over their clip, and a media layer's position, size, rotation and opacity over the timeline. Each animated setting gets its own row under its lane, where you can move, copy, ease and repeat keys, snap them to the song's beat, or record a slider's moves while the song plays. Settings can also be grouped to follow one curve. Outside keyframes: hold Ctrl to drag sliders, clips and keys slowly, and Ctrl+scroll zooms the timeline from anywhere over it. Trimming a clip's start leaves its footage where it was. Projects can run up to ten hours, and removing media or deleting a preset can be undone. Effects no longer pixelate a media layer, and sliders stay smooth in long projects.

Layers already in a project keep their bleed; only new ones start without it. Media layers with effects render sharper than they did, so an older project can look crisper.


### Added

* Animate effect sliders, and a media layer's position, size, rotation and opacity, with keyframes ([f3a20e3](https://github.com/zivavu/OpenMosh/commit/f3a20e32fd9fdc206a1954db7ff3985768309cc8), [09e8ac3](https://github.com/zivavu/OpenMosh/commit/09e8ac3a8ec96c5bbbedc7ea0258b6e1d0c3b059), [2eb97f2](https://github.com/zivavu/OpenMosh/commit/2eb97f2b7c0fc609caa02e8c2a642c91d0a59a07))
* Color an animated slider by whether it sits on a key, show its diamond faintly, and stop animating from the diamond's right-click menu ([a5456eb](https://github.com/zivavu/OpenMosh/commit/a5456eb67c8511d4d42748579cea1b9105b83412), [d03a590](https://github.com/zivavu/OpenMosh/commit/d03a590faa3b05481e6df8ab233d8560b756f9fb))
* Ease keys in or out, or overshoot or bounce into the next one ([191f63e](https://github.com/zivavu/OpenMosh/commit/191f63ed2ec71dfb9031d8f6b977779553792cf0))
* Group effect settings, or a layer's placement values, to follow one keyframed curve ([472bcce](https://github.com/zivavu/OpenMosh/commit/472bccee7f03c90d6d5137fb61e5f62cec54674a), [f5cd94f](https://github.com/zivavu/OpenMosh/commit/f5cd94f9e6b1b1f791b40adf5719455610427c27))
* Hold Ctrl to drag sliders, clips and keys slowly ([b399dbb](https://github.com/zivavu/OpenMosh/commit/b399dbbf7b755ed5d8cdaa6f7892cffa02ed7ee8))
* Keep a Mask's painting and image in presets ([5340bcf](https://github.com/zivavu/OpenMosh/commit/5340bcf2cfee0af9bfeb00b919e42fdf063e9516))
* Keep a clip's footage and effect keys in place when you trim its start, split it, or drag the edge between two clips ([8659a2b](https://github.com/zivavu/OpenMosh/commit/8659a2bf2d0ec53d3bea01e1eaa7509e542213f1), [af78beb](https://github.com/zivavu/OpenMosh/commit/af78bebc42f10e8315c4bd6e927ce17759e32844), [b72a6e8](https://github.com/zivavu/OpenMosh/commit/b72a6e885ee513b1292ed15e70403be6a6e35e32), [f60e5ac](https://github.com/zivavu/OpenMosh/commit/f60e5acf1a45d15549d3d2c7a04a27991d0a6466))
* Let editor projects and slideshows run up to ten hours, and play the sound of videos longer than 20 minutes ([c80ed01](https://github.com/zivavu/OpenMosh/commit/c80ed01f657bf6ed23c10b2b1e06b8740149f537), [bcf0404](https://github.com/zivavu/OpenMosh/commit/bcf040484e36a1ff7e71d838c9bd31ee6d52de85))
* Move Show FPS and Highlight selected layer into Settings ([1c10dc5](https://github.com/zivavu/OpenMosh/commit/1c10dc596f20798e949ff928d21c356375de0aaf))
* Move, copy, paste and nudge keys on the timeline, snap them to the song's beat grid, repeat them on the beat to the clip's end, and jump between them with J and K ([424a496](https://github.com/zivavu/OpenMosh/commit/424a496f6257e3df9778b91234bc8f323746e1c6), [8a7f01c](https://github.com/zivavu/OpenMosh/commit/8a7f01cceec5c759555b3f309f5c70e8c2493e5a), [372e0aa](https://github.com/zivavu/OpenMosh/commit/372e0aaa7ccc62ea220a82c375633513d8a93654), [59d8886](https://github.com/zivavu/OpenMosh/commit/59d88867a95e1321a55f49142b99637dc6161972))
* Offer Undo when you remove media or delete a preset ([34e7a8e](https://github.com/zivavu/OpenMosh/commit/34e7a8e8bec6c46ef83523522d3ad849a75c5d65))
* Record a keyed slider's moves while the song plays ([1c8ca53](https://github.com/zivavu/OpenMosh/commit/1c8ca53d458aee7986ae50eada36e74864779f9b), [9fd686c](https://github.com/zivavu/OpenMosh/commit/9fd686cabfca9d16c8e9c7bf0ff427d7936c97a7))
* Select keys in bulk or by Shift-dragging over a lane, then delete or simplify them; the key a slider edit or the panel's arrows land on gets selected too ([181d1e6](https://github.com/zivavu/OpenMosh/commit/181d1e67b82589f617ef067c92ee445b8c5e4eaf), [ea167fc](https://github.com/zivavu/OpenMosh/commit/ea167fcb362b54e51071ff03e371e1a7301a8a82), [74b423d](https://github.com/zivavu/OpenMosh/commit/74b423d834a89117cbb0cc474577d66d709ea823), [13618cc](https://github.com/zivavu/OpenMosh/commit/13618cc5a4627463ab23f92efdf58739d14a3cbf))
* Show each animated setting in its own row under its lane, naming the settings a key holds; drag a key to see its value, type one in, make the row taller, or double-click to add media edit keys ([f788605](https://github.com/zivavu/OpenMosh/commit/f788605d37d5e395c0a905216e38a0c912efe786), [91d80dc](https://github.com/zivavu/OpenMosh/commit/91d80dc02ad35856d8550e79809064eed8eb9059), [cccda6d](https://github.com/zivavu/OpenMosh/commit/cccda6d49f16be05376d56371681f2d006407dbc))
* Start new layers with no bleed ([ab8c772](https://github.com/zivavu/OpenMosh/commit/ab8c7727157aaf36ed78d39581b20053cc721329))
* Turn on Drives FX from an audio clip's bar, and see what an audio clip offers in the effects panel ([ed0a279](https://github.com/zivavu/OpenMosh/commit/ed0a279d58d899b3539989095ab8e1b1c9a2ce66), [3ed4cff](https://github.com/zivavu/OpenMosh/commit/3ed4cff9be38c85bff7a38b851db23084b60af0d))
* Zoom the timeline with Ctrl+scroll from anywhere over it, scroll it while you Shift-drag a box over clips, and move the start marker to the playhead with D ([3e4726a](https://github.com/zivavu/OpenMosh/commit/3e4726afc7eae5e437fe74dde87cfbf907c034f9), [cf91507](https://github.com/zivavu/OpenMosh/commit/cf91507c960463a219ccf4077dabe9299f52926c), [f2205c2](https://github.com/zivavu/OpenMosh/commit/f2205c2a8430a1918e96a5cd158dfadc7d855e37))


### Fixed

* Close a right-click menu with a click or Esc anywhere else ([37ade46](https://github.com/zivavu/OpenMosh/commit/37ade46f70a6080814384ed22a0a480ab44270ce))
* Keep a new project's name when you close the tab right after Saved ([139a587](https://github.com/zivavu/OpenMosh/commit/139a587a78b9bad86dc9cbb657f43646bca35289))
* List sound added to an editor lane in the song library right away ([8db4b2d](https://github.com/zivavu/OpenMosh/commit/8db4b2d17e490a4b588b672d12cec61d078b6acd))
* Make the effects panel's empty-state text and the Mosh panel's labels, chips and tabs easier to read ([78ecd86](https://github.com/zivavu/OpenMosh/commit/78ecd86773c484c76d279415e93267440432a88c), [5f8ba12](https://github.com/zivavu/OpenMosh/commit/5f8ba12e359ffc9006d4b685ec880000bdacaf63))
* Say why BPM Detect is off, and what to do instead ([5ba25b7](https://github.com/zivavu/OpenMosh/commit/5ba25b706adcdd05788879b5305ff4dbab474519))
* Stop effects from pixelating a media layer ([14d47ac](https://github.com/zivavu/OpenMosh/commit/14d47ace0ebd45586dcede8983bf598b1800b80e))


### Faster

* Keep sliders smooth while you drag them, even in long projects or on clips full of keyframes ([4ad2efa](https://github.com/zivavu/OpenMosh/commit/4ad2efa2eccf84b257b3b8a131dfd9821d8ba838), [0297500](https://github.com/zivavu/OpenMosh/commit/0297500c0510137cc427a7eb989c28865008089c), [f348f19](https://github.com/zivavu/OpenMosh/commit/f348f198d2d69f690c16bd3a27b9c20d34eb6291))

## [1.0.4](https://github.com/zivavu/OpenMosh/compare/v1.0.3...v1.0.4) (2026-11-10)

The editor can now save the frame under the playhead as a PNG or JPG. Record's settings have a video quality choice, from Small for sharing in chats to Max for YouTube or editing later; Standard keeps the bitrate exports had before. In the editor you can flip media by dragging Scale X or Y below zero, and remove media from the rail with the trash button on its thumbnail (Ctrl+Z puts it back). Generate takes several generator types at once. Glows no longer turn into a bright wash over a transparent background. A mosh for a PNG or JPG leaves out effects that only show during playback, a new 3D Transform starts facing the camera, and a roll clears the preset's highlight once it changes the chain.

3D Transforms already in a project keep their angle; only new ones start facing the camera.


### Added

* Flip media by dragging Scale X or Y past zero ([d7bd4b3](https://github.com/zivavu/OpenMosh/commit/d7bd4b3561c2570c67bb19063e878b19832436ed))
* Pick a video quality in Record's settings ([6cfea5e](https://github.com/zivavu/OpenMosh/commit/6cfea5ee63435ca9ef3e1a0bd6353f3dd60e94ee))
* Pick several generator types at once in Generate ([9f2cbf2](https://github.com/zivavu/OpenMosh/commit/9f2cbf24a23a926636a344a135a96e13046441f0))
* Remove media from the rail with its trash button ([410f4c9](https://github.com/zivavu/OpenMosh/commit/410f4c907b9452fc27af903523900a3b82d02065))
* Save PNG and JPG stills from the editor ([da2bd45](https://github.com/zivavu/OpenMosh/commit/da2bd4520bd7d2935b519a1c258dbdfbf3eed72e))


### Fixed

* Deselect the preset after a roll ([68aaa1f](https://github.com/zivavu/OpenMosh/commit/68aaa1fd5867540c9d661d9c3dd3a2490d93ac83))
* Skip motion-only effects when moshing a PNG or JPG ([fcf5836](https://github.com/zivavu/OpenMosh/commit/fcf5836a6dafa3448abf2a07c221613ee6f0ef75))
* Start 3D Transform facing the camera ([0069fc5](https://github.com/zivavu/OpenMosh/commit/0069fc52308be2386aeafd415725660fb56e9dd3))
* Stop glows washing out over a transparent background ([ab216b1](https://github.com/zivavu/OpenMosh/commit/ab216b12e36469b5a8e58576320a6c92b20ea7e4))

## [1.0.3](https://github.com/zivavu/OpenMosh/compare/v1.0.2...v1.0.3) (2026-11-04)

Reopening a slideshow whose song ran longer than its export length no longer cuts its segments down to that length and saves over them, which made edits seem to vanish. Renaming a song no longer wipes a slideshow's cuts or adds a second copy of the song to the library. In slideshow mode, S now splits the segment under the playhead, as it does in the editor.

Cuts already lost to this bug don't come back, and copies of a song that a rename already added stay in the library until you remove them.


### Added

* Split slideshow segments at the playhead with S ([814e342](https://github.com/zivavu/OpenMosh/commit/814e34207bd1295e1502303083d53780df09931b))


### Fixed

* Keep a slideshow's cuts when you reopen it, and a project's work when its song is renamed ([3cef18a](https://github.com/zivavu/OpenMosh/commit/3cef18a306cf4d0de8ec88c6fc17bbda8d394aca), [577187a](https://github.com/zivavu/OpenMosh/commit/577187ad0f3cad736bb8e42969d22c0f7a14beef))

## [1.0.2](https://github.com/zivavu/OpenMosh/compare/v1.0.1...v1.0.2) (2026-11-04)

There's a new Settings window in the top bar. It can swap sliders for number fields, so you can type an exact value, and it has a high contrast mode with brighter text and lines on a darker background. Optimize large videos and Show spectrum moved there from the Mosh settings. Without changing any setting, sliders are brighter and easier to grab, and the top bar and lane names are easier to read. The editor's lanes also scroll with the mouse wheel now.


### Added

* Add a Settings window with number inputs in place of sliders and a high contrast mode, and move Optimize large videos and Show spectrum into it ([88e14b6](https://github.com/zivavu/OpenMosh/commit/88e14b6b86f1a6c78740631b825e97497d885726), [2f8eea9](https://github.com/zivavu/OpenMosh/commit/2f8eea9133c27f5d76569948e0cb3f1e82d4a4a3), [01082db](https://github.com/zivavu/OpenMosh/commit/01082dbc4ac1acbf4505fd793097ce38e0af644f), [7693009](https://github.com/zivavu/OpenMosh/commit/769300925400e46b43811a79c948ef39faf150ce))
* Make sliders easier to see and grab, and raise the contrast of the top bar and lane names ([71d7035](https://github.com/zivavu/OpenMosh/commit/71d7035971d340150324a65e1966be2debadf323), [9535821](https://github.com/zivavu/OpenMosh/commit/9535821cdeaceef1447dd8265450a5e6aa69112e), [c5b6ef9](https://github.com/zivavu/OpenMosh/commit/c5b6ef9f2b9d4b7f7efc428e4e3e8ef6ff4c6482))
* Scroll the editor's lanes with the mouse wheel ([a97674d](https://github.com/zivavu/OpenMosh/commit/a97674d29f390ce75000b8443319434e17d57874))

## [1.0.1](https://github.com/zivavu/OpenMosh/compare/v1.0.0...v1.0.1) (2026-11-03)

Videos can now export as MP4 as well as WebM; pick one in Record's settings. MP4 plays in the iPhone Photos app and on Instagram, where WebM doesn't. Phones get the Record button too, and start on MP4. In the editor, Add a project shows what each project looks like, puts slideshows and single edits on their own tabs, and asks whether a project's song comes along. The shortcuts list is ordered by task, and fast slideshows stay on the beat in the editor preview.


### Added

* Export videos as MP4, and record them on phones ([44610a8](https://github.com/zivavu/OpenMosh/commit/44610a85083b08f03d673c79a9e28d0e6558f80c), [a29e9f4](https://github.com/zivavu/OpenMosh/commit/a29e9f46d7e4729feffa030fc2356e91ca837a0e))
* See what each project looks like in Add a project, with slideshows and single edits on their own tabs, and choose whether a project's song comes along ([2c8e57f](https://github.com/zivavu/OpenMosh/commit/2c8e57f92166f53b65072fb5b5616a5e8197ab7b), [ea2f635](https://github.com/zivavu/OpenMosh/commit/ea2f635629e4463db75333deb0f5120ca626a680), [b59e88f](https://github.com/zivavu/OpenMosh/commit/b59e88fa6e34be2165e99964a0863ff9fc193260))
* Order the shortcuts list by task ([8bc5205](https://github.com/zivavu/OpenMosh/commit/8bc520559a1bb4cc8d308b05a58dbd08fda27be9))


### Faster

* Keep fast slideshows on the beat in the editor preview ([e1bf8e9](https://github.com/zivavu/OpenMosh/commit/e1bf8e9d690bf21016c10326808bd9968246b57d))

## [1.0.0](https://github.com/zivavu/OpenMosh/compare/v0.9.27...v1.0.0) (2026-10-31)

This is OpenMosh 1.0. The editor can now pull in your other work: a saved slideshow or single edit goes onto the timeline as one clip, and Update brings in what you change in it later. Datamosh is a new effect whose keyframes land on the beat. You can record your microphone onto an audio lane while the project plays, and resize text by dragging its box on the preview. The library drawer has a search box and stays open after you pick something.


### Added

* Add a Datamosh effect with beat-synced keyframes ([2c0c7e2](https://github.com/zivavu/OpenMosh/commit/2c0c7e2c30c534d9a4c546d14b4303b4ce9a86d7))
* Add a saved slideshow to the editor as one clip, in its own frame and fit ([016e5da](https://github.com/zivavu/OpenMosh/commit/016e5da1d9e9f7eff7bec5d876982dd5004c15b4), [681965e](https://github.com/zivavu/OpenMosh/commit/681965e96aac0eb41684e16cb991caebd3940ecb), [40287bf](https://github.com/zivavu/OpenMosh/commit/40287bf7633f65bc1c2bb3ed6ffdf64d93689a6d), [cfce50d](https://github.com/zivavu/OpenMosh/commit/cfce50d24ff0587fb45a85557ba506438b334c49))
* Add a saved single edit to the editor as one clip ([19765d0](https://github.com/zivavu/OpenMosh/commit/19765d0200770e90d42645cac70d49c5334db526))
* Record your microphone onto an audio lane while the project plays ([c905dfa](https://github.com/zivavu/OpenMosh/commit/c905dfae835cbfb37290d3a36473101451cbe982), [7f27d54](https://github.com/zivavu/OpenMosh/commit/7f27d542e870b09e6596f58874641aa8aa274d80))
* Search your saved projects and songs in the library drawer, which stays open after you pick one ([5089f75](https://github.com/zivavu/OpenMosh/commit/5089f75f0ccbf8ac42e88505123a550b5097593c), [a9c2d88](https://github.com/zivavu/OpenMosh/commit/a9c2d8850b1ae576d1de2ae5bc3fc14cc0f9c477))
* Resize text by dragging the edges of its box on the preview, and make its outline up to 20 wide ([5d63280](https://github.com/zivavu/OpenMosh/commit/5d6328028e69fc1bf9a65ecf4fba3a59430ffd39), [7d4eb29](https://github.com/zivavu/OpenMosh/commit/7d4eb29cc2e8e19c95ceba6ce6860a2b87d7096a))


### Fixed

* Step through dropdown options with the up and down arrows ([d1443b1](https://github.com/zivavu/OpenMosh/commit/d1443b152d602353ee79fc6e584fa14725a07b64))
* Stop sound dropped into the editor showing as undecodable ([70bf72d](https://github.com/zivavu/OpenMosh/commit/70bf72d83c3b7ac3e18c64db575a3f8f2b2fe5ed))
* Stop hitches at cuts on a layer that plays three videos ([ffbc345](https://github.com/zivavu/OpenMosh/commit/ffbc3451ca29685aaec0ceba16ef7f782c2a4154))
* Say "Saves on pause" instead of "Saving…" during playback ([202dff1](https://github.com/zivavu/OpenMosh/commit/202dff16cf567ed25c6677a8c285b084e83a29fc))

## [0.9.27](https://github.com/zivavu/OpenMosh/compare/v0.9.26...v0.9.27) (2026-10-25)

Edit media opens again. Since 0.9.26, opening it from a clip's panel or the Media rail froze the editor. Video clips on the timeline also show the video's own frames along their length now, following its trim, speed, loops and bounces, where they used to repeat its first frame.


### Added

* Show a video's frames along its timeline clips ([46b448a](https://github.com/zivavu/OpenMosh/commit/46b448af4c4c085590b16d9599a7e7fca02780ec))


### Fixed

* Stop the editor freezing when Edit media opens ([a0af3d0](https://github.com/zivavu/OpenMosh/commit/a0af3d008acdd55e8dbfb1d3cf2fed5e9841bfcb))

## [0.9.26](https://github.com/zivavu/OpenMosh/compare/v0.9.25...v0.9.26) (2026-10-24)

A slideshow no longer needs a song: without one it runs for its export length at a BPM you set. In Single and Slideshow modes the library drawer lists your other projects and opens them, and in the editor Ctrl+Z now takes back crop, key and erase edits. The rest is fixes. Blur, Glow and Ghosting draw on graphics cards without float render targets, photos bigger than the card's texture limit show up, long webcam takes save to disk, and a very long video loads without its sound instead of running the tab out of memory.

Saved projects open as before. A slideshow file without its song now opens instead of being turned down. A project file whose song or media shares a name with one you already have keeps its own and leaves yours alone. Two fixes can change how a saved project looks: a Mask with White set below Black now inverts its ramp, and a frequency band narrowed to one point stays that narrow after a reload instead of widening to the full range.


### Added

* Make a slideshow without a song, at your own BPM and length ([72df6ea](https://github.com/zivavu/OpenMosh/commit/72df6eaeb1be5b2f7ffac3adc1a199949cb83a34))
* Open other Single and Slideshow projects from the library drawer ([f350320](https://github.com/zivavu/OpenMosh/commit/f3503202f7138e1522084f6f816a3356f77a0416))
* Undo crop, key and erase edits with Ctrl+Z ([a0c2d84](https://github.com/zivavu/OpenMosh/commit/a0c2d8425dc1251bb30beb845744351f5f3c0e74))


### Fixed

* Draw Blur, Glow and Ghosting without float render targets, and show photos bigger than the graphics card's texture limit ([136c7a8](https://github.com/zivavu/OpenMosh/commit/136c7a8d9d2946f14099e1bad777d173583904d5), [11cd3a5](https://github.com/zivavu/OpenMosh/commit/11cd3a58ddfd915e066eb4718882d8cb3bad9a73))
* Save long webcam takes to disk, say when the camera disconnects during a take, and let Escape cancel the countdown ([58f694e](https://github.com/zivavu/OpenMosh/commit/58f694e055db0b98dddd7399aa8e80e9e92fd925), [0026462](https://github.com/zivavu/OpenMosh/commit/00264624ec4b8f399df842fa249605180721864a), [0e36d7d](https://github.com/zivavu/OpenMosh/commit/0e36d7d8a9936c8529a451ea1509e0ac45ade130))
* Leave out a very long video's sound so the tab doesn't run out of memory, free a project's video decoders when you leave it, and stop building a preview copy after you leave Single mode ([a0b3fd8](https://github.com/zivavu/OpenMosh/commit/a0b3fd8e720230f569110124309e64d6ff8bc512), [d8289c6](https://github.com/zivavu/OpenMosh/commit/d8289c6b6e19cac9d8a4ea6a4e4d839691c10d51), [8eabf89](https://github.com/zivavu/OpenMosh/commit/8eabf89fdd5b498037593c273b38996b8290ee3d))
* Keep a project's own song and media when another file has the same name, and read back a backup with exactly 65,535 files ([d8899c6](https://github.com/zivavu/OpenMosh/commit/d8899c62eceacc84dd6cc0374cf3d03c22d8e91b), [03c3f4f](https://github.com/zivavu/OpenMosh/commit/03c3f4f97c70669d2bd0b391e9a3448b24b4898e), [d231110](https://github.com/zivavu/OpenMosh/commit/d231110a4461b8d3be83406226f42ec56fbf0079))
* Keep pasted LRC lyrics inside the song's span, and keep a lane you named Lyrics out of the lyrics sync ([7a08665](https://github.com/zivavu/OpenMosh/commit/7a08665a20d3b9db42f6efcf4500a824faa3ad04), [902ea3a](https://github.com/zivavu/OpenMosh/commit/902ea3ae6f6dd0ac72c71ebfbc131c64115f9674))
* Keep a narrow frequency band after a reload and normalize off when you turn it off mid-measure, and say when a song has no beat to find ([e747b18](https://github.com/zivavu/OpenMosh/commit/e747b1848da6cae16306e5e46002b6ea253614fd), [38bf9ea](https://github.com/zivavu/OpenMosh/commit/38bf9ea6d127f957d8e7d7e8fb2f6d5aa5d0373a), [c5cdd90](https://github.com/zivavu/OpenMosh/commit/c5cdd90e95079468163215a40ea1a6058f0ddf3f))
* Export a Single edit whose song span was dragged shut, leave an unreadable slide blank in the video, and keep an export running when the browser goes back ([e7e1641](https://github.com/zivavu/OpenMosh/commit/e7e1641815e82d7f0517d564e29540bafc12a14f), [f750816](https://github.com/zivavu/OpenMosh/commit/f750816dda0b4d7768181d812014608c725d0d97), [e653156](https://github.com/zivavu/OpenMosh/commit/e65315639c1ea53efb6fc8d418c636782e24609f))
* Invert a Mask's ramp when White sits below Black ([2062f76](https://github.com/zivavu/OpenMosh/commit/2062f76264081cc13c708f2f2f3f1a65dfe6db7e))
* Stay on the start screen when you go back while a project opens, skip the start-screen demo quietly when it can't draw, open the About page offline, and reload after a deploy even when site storage is blocked ([a2b164f](https://github.com/zivavu/OpenMosh/commit/a2b164f4473dfbe6a819b9c4d85aa7020b86ff17), [e78774d](https://github.com/zivavu/OpenMosh/commit/e78774db40eab884803e30e7b5c363e156aec4fc), [aba7fcc](https://github.com/zivavu/OpenMosh/commit/aba7fcc559dec5e80c883a0d8748317f529091ba), [9d696c7](https://github.com/zivavu/OpenMosh/commit/9d696c7464407ddff1ee9b9f04c37f4bbe2a980c))
* Smaller fixes to baking with V, trim drags when Edit media closes, "Saving…" after a quick undo, and a project's name as you type it in the drawer ([769ac44](https://github.com/zivavu/OpenMosh/commit/769ac446edde1a5059748cb1bcb13d30cde9ea46), [31d4e5f](https://github.com/zivavu/OpenMosh/commit/31d4e5f3178e744f2b138a5f36ef7ad5338229d3), [aa2073b](https://github.com/zivavu/OpenMosh/commit/aa2073bc678062531409ad2fc581d6750949c794), [f3c8650](https://github.com/zivavu/OpenMosh/commit/f3c86508d98ce7844bdbe89cac179723677c6486))


### Faster

* Stop a frequency range drag from stuttering and piling up memory ([c685fe7](https://github.com/zivavu/OpenMosh/commit/c685fe7e2b2bc2da402d659d13896a916c50ffc8))

## [0.9.25](https://github.com/zivavu/OpenMosh/compare/v0.9.24...v0.9.25) (2026-10-22)

Saving a backup spins its button while it packs, then names the file it wrote; loading one says what came back: how many projects, media files, songs and fonts. Pasting lyrics that carry LRC timestamps times them for you. Beat-synced effects and Snap line up with the song's first beat, and pixel-sized effects such as Pixelate and Halftone keep the same look from preview to export. Portrait videos from phones open upright, crop, erase and trim drags work with a finger, and a click in Edit media no longer shifts the crop. Ctrl+Z takes one colour drag or two quick clip drags back as a single step each, and can undo a BPM typed over none.

Saved projects open as before. A single edit's project file now keeps its song's trim and loudness match, and a project remembers where its first beat falls; projects saved before this keep starting at zero. Re-exporting a project with pixel-sized effects can look different from its earlier export, since exports now match the preview. A slideshow file that arrives without its song is turned down up front instead of importing and then losing it.


### Added

* Show progress while a backup saves or loads, then confirm it ([2f2a934](https://github.com/zivavu/OpenMosh/commit/2f2a934ef719283898428aa7f20b0dd3eda4d960))
* Time pasted LRC lyrics from their own stamps ([bf7171d](https://github.com/zivavu/OpenMosh/commit/bf7171d0c523582d333a8aed9d84d86cc0008458))


### Fixed

* Line beat-synced effects and Snap up with the song's first beat ([bd0e486](https://github.com/zivavu/OpenMosh/commit/bd0e486e9e13fbff488226b6dbfcc8b9bc99b5bc))
* Stop a click from moving the crop in Edit media, keep an erase stroke when Escape closes it mid-stroke, repeat a start-trimmed clip from its in-point, and let its crop, erase and trim drags work on phones ([c4c1014](https://github.com/zivavu/OpenMosh/commit/c4c10149d6a82002d8d97797e5db6dc779e61f76), [fd34788](https://github.com/zivavu/OpenMosh/commit/fd347888077d07195aa399084104213d66267234), [f7fdccb](https://github.com/zivavu/OpenMosh/commit/f7fdccb492b6ff04b673b47402d5e58996c6210f), [ac01c7c](https://github.com/zivavu/OpenMosh/commit/ac01c7c7a71e97736fd2e1d9403a8e113662648c))
* Export pixel-sized effects at the scale the preview shows ([46f927e](https://github.com/zivavu/OpenMosh/commit/46f927e4bf698e3f9aaea3e6fa78187900c88b93))
* Make one colour drag and two quick clip drags single undo steps, and let Ctrl+Z take back a BPM typed over none ([fd8dc2a](https://github.com/zivavu/OpenMosh/commit/fd8dc2a1a2b992aad7d151bbf181865efcd01bf7), [3fb4c59](https://github.com/zivavu/OpenMosh/commit/3fb4c59ad7770931f1f033cc180f9014e6fc2b35), [1a8d6eb](https://github.com/zivavu/OpenMosh/commit/1a8d6eb85b0d21bbb2fb36567f87c0aa6679da6c))
* Open portrait videos from phones upright, bring back a paused video's frame after the GPU resets, and sharpen the preview after moving to a screen with another pixel ratio ([8cc49cc](https://github.com/zivavu/OpenMosh/commit/8cc49cc21ba383e246a62f2d6c1c2593473aaa47), [f80fc8f](https://github.com/zivavu/OpenMosh/commit/f80fc8f7a002d5199ac7275f19d319aadfaaa541), [bd9553d](https://github.com/zivavu/OpenMosh/commit/bd9553d386ad76cffdeea378010a839f4cd88a4a))
* Keep earlier photos when dropping more into a new slideshow, and stop a file dropped beside the upload box from leaving the app ([b7c90ef](https://github.com/zivavu/OpenMosh/commit/b7c90ef9fe7adde58d25b5e2acccc51127bcbb08), [d4c0736](https://github.com/zivavu/OpenMosh/commit/d4c0736b7fac3175cf4cfa1d773cd9b0e7a40e9d))
* Keep a single edit's trim and loudness match in its project file, and turn down a slideshow file that arrives without its song instead of losing it later ([854d5e0](https://github.com/zivavu/OpenMosh/commit/854d5e024182afbd065b1270887bbdf030799fad), [2032068](https://github.com/zivavu/OpenMosh/commit/2032068e066a67f7e711423b6d2ceb40968ec064))
* Draw every script a Google Font covers, explain when a site blocks its font link, and wrap captions that have no spaces ([1ae10bd](https://github.com/zivavu/OpenMosh/commit/1ae10bd21550b1646384bdccd56b15be5ec74b4f), [dac94c1](https://github.com/zivavu/OpenMosh/commit/dac94c1ca71ef2de48bc48c106af38ea65e95f6f), [c3df46e](https://github.com/zivavu/OpenMosh/commit/c3df46ec6b4207d2cb0428f4e253cd39b082f275))
* End a clip drag wherever the button is let go, scroll the timeline when a joined clip's boundary reaches its edge, and update song clip labels as soon as the song is renamed ([848e890](https://github.com/zivavu/OpenMosh/commit/848e890b55556350e86b803abbd253746c88c677), [5581581](https://github.com/zivavu/OpenMosh/commit/55815817ba4dd9e308f187979490d39fa17bbff3), [2a23991](https://github.com/zivavu/OpenMosh/commit/2a2399182580ce1fae2859774dcc936aa1a0527e))
* Keep hand tweaks when the clip bar's Mosh rolls a new one, and number a preset saved under a name already taken ([d7226ef](https://github.com/zivavu/OpenMosh/commit/d7226ef924ea909552bf5bd51b9f01be25bb0f90), [354489e](https://github.com/zivavu/OpenMosh/commit/354489e6328ba58b83715f4e2f614bd07a44fe5d))
* Keep Hindi and Thai project names whole in file names, and keep one backup running at a time even after closing Storage ([2b9ba9b](https://github.com/zivavu/OpenMosh/commit/2b9ba9bd354fecfa53debd63447534b39c1c9a42), [7888538](https://github.com/zivavu/OpenMosh/commit/7888538480a09484f87b0dc7e4b19099af6a774f))
* Smaller fixes to a slide's preview copy, the notice a transparent GIF gets, the webcam dropping out mid-take, a hex colour typed without #, and audio-linked effects when their song is removed ([3560187](https://github.com/zivavu/OpenMosh/commit/3560187d71a395e88904fffc293640e00f0ea11d), [ad0e92b](https://github.com/zivavu/OpenMosh/commit/ad0e92b9109ddf4ac1c9c5d283496f3272e494f4), [d0f0922](https://github.com/zivavu/OpenMosh/commit/d0f0922114e4fbf9fcb26cee5df154c142134c20), [32c7e3e](https://github.com/zivavu/OpenMosh/commit/32c7e3ea6a44bc3f38c4cbe7a0019bed49ff2b34), [f12fd4b](https://github.com/zivavu/OpenMosh/commit/f12fd4be3cf5e1693d10eb65bbf5dfa4a5655405))


### Faster

* Free a generated image's preview when the editor closes, and let go of the old audio nodes when Single mode swaps songs ([2af4161](https://github.com/zivavu/OpenMosh/commit/2af4161689e63eb71cb312b712517d14e98ac422), [4afbb32](https://github.com/zivavu/OpenMosh/commit/4afbb329fe8c1960a18dbd93cb970722de9954a8))

## [0.9.24](https://github.com/zivavu/OpenMosh/compare/v0.9.23...v0.9.24) (2026-10-21)

You can paste a copied image straight into the editor or the upload screen, and the rotate handle settles on right angles as you drag past them. The rest is fixes. Ctrl+Z takes back a project's growth along with the drag or song that caused it, and no longer gains empty steps from clip clicks or webcam takes. Videos keep playing where they were when their preview copy arrives, sound loops and stops at the span end in a background tab, 3D models play blend shapes and draw even when built from thousands of parts, and Motion Mask no longer saves a dark picture.

Saved projects open as before. Tunnel at zero Decay now fades its trail slowly instead of building up to white, so a project using it looks different. Text you removed from a single edit stays removed after a reload.


### Added

* Paste a copied image to add it ([8b845e5](https://github.com/zivavu/OpenMosh/commit/8b845e5bb496b1364ca2f4d76b79180f2d3f0e87))
* Rotate handles stick at right angles ([80c766a](https://github.com/zivavu/OpenMosh/commit/80c766a28a7d371227c85cf8eb06894e6bd0170a))


### Fixed

* Undo a project's growth and the span along with the drag or song that made it longer ([d03c2bb](https://github.com/zivavu/OpenMosh/commit/d03c2bb82b9c8091ec830b2464c091ae2e2f244d), [910de1d](https://github.com/zivavu/OpenMosh/commit/910de1dc01a52b175527b3f4511b6eb640f6f597))
* Stop clip clicks and webcam takes from leaving stray Ctrl+Z steps, and slideshow undo from putting the last song's cuts or text on a new song ([5543efd](https://github.com/zivavu/OpenMosh/commit/5543efdb3c5091b9b5f7b77664a7cd5a82959c85), [fa6e09d](https://github.com/zivavu/OpenMosh/commit/fa6e09d6b66d2a6215b4f510a2cbca014d046ec8), [818332b](https://github.com/zivavu/OpenMosh/commit/818332bfdd7dd730600693d740d09f90161bbcb3))
* Keep videos playing where they were when their preview copy lands, and stop making a preview copy you turned off ([2f10ded](https://github.com/zivavu/OpenMosh/commit/2f10ded9dd5625a64b9888eedbd1bebf1d3c7168), [9798e32](https://github.com/zivavu/OpenMosh/commit/9798e324c1f74beb42dc57a0c63c8d3e873b75b1), [f18b62b](https://github.com/zivavu/OpenMosh/commit/f18b62ba688c27d554f98afc63dca2336ff90c7d))
* Keep sound looping, and stopping at the span end, in a background tab ([99f8e9b](https://github.com/zivavu/OpenMosh/commit/99f8e9b7b170e0621bc41bf816e12ecd3e9a1a5f), [fba2f94](https://github.com/zivavu/OpenMosh/commit/fba2f948c5d5264947b63cfcad62566af4673b1b))
* Play blend shapes on 3D models, draw ones built from thousands of parts, and turn down compressed ones that claim more data than they hold ([b6227c9](https://github.com/zivavu/OpenMosh/commit/b6227c9d77b1dca5f79487be529f01548f0a86b5), [f04d160](https://github.com/zivavu/OpenMosh/commit/f04d16042ba19dd6f5952daaa970e899369a2e51), [a7146d3](https://github.com/zivavu/OpenMosh/commit/a7146d340581a82040afd022f457a87b33713fea))
* Draw generated images again after the graphics card resets, and stop a crafted one from using hundreds of MB ([c7e34b9](https://github.com/zivavu/OpenMosh/commit/c7e34b93497859c03d4fb22b6e260c6475923faa), [1709f8d](https://github.com/zivavu/OpenMosh/commit/1709f8d124f92d47371ce7afb7ae3865144a4b3f))
* Keep text, lyric timings and slideshow cuts where you left them: removed single-mode text stays gone, a dropped song starts without the last one's text, a longer song keeps its slideshow cuts, and the sync dialog keeps unapplied timings ([12b9e35](https://github.com/zivavu/OpenMosh/commit/12b9e352f97bcfd042226a404f5d5c22c00bca89), [44e573a](https://github.com/zivavu/OpenMosh/commit/44e573ae1076297da053b4e0a7e2479baaa36eed), [59f22b3](https://github.com/zivavu/OpenMosh/commit/59f22b3250c0385034a727a131ad719b08cba322), [d5792c1](https://github.com/zivavu/OpenMosh/commit/d5792c1c76170caf6ad106791fe3cd31d67ac67d))
* Stop Tunnel turning the picture white at zero Decay and Motion Mask saving a dark picture ([6557490](https://github.com/zivavu/OpenMosh/commit/655749068dc941bed1ccfd7d1a3bd5b7ff371326), [678cf1d](https://github.com/zivavu/OpenMosh/commit/678cf1d33f7b4d95cbd3fc50bc7f26bd472deac4))
* Smaller fixes to the span handles, double-clicking clips, Snap on the beat, media drops and slideshow photos ([b95c7e9](https://github.com/zivavu/OpenMosh/commit/b95c7e93b907785d00c23b695d107401f71b343f), [f467717](https://github.com/zivavu/OpenMosh/commit/f467717457bcb44881ee464c6c15a5e6deed787c), [fe5dc43](https://github.com/zivavu/OpenMosh/commit/fe5dc43f13d49e928e48d883b907118749d1a1f3), [fce6f8a](https://github.com/zivavu/OpenMosh/commit/fce6f8a441dd3feefdb65d0b1cb527c53bf0414f), [cd3297a](https://github.com/zivavu/OpenMosh/commit/cd3297aee9fa229e4eaf87d82abb2d6eb5a1fdf7))

## [0.9.23](https://github.com/zivavu/OpenMosh/compare/v0.9.22...v0.9.23) (2026-10-21)

You can flip and crop the webcam picture, and the notice on the old open-mosh.vercel.app address now downloads a full backup for you to load on openmosh.com. The rest is fixes. Your work holds up when a read fails or another tab saves, Ctrl+Z covers Clear sources, a detected BPM and a shortened project, and presets and the mosh arrows keep painted Masks, locked effects and your tweaks. Bounced 4K clips export without running out of memory.

Saved projects open as before. A failed read no longer empties a project's media pool or puts an older copy of a timeline over a newer one, and a damaged save or backup opens instead of breaking the editor. A backup holding timelines from a newer OpenMosh is turned down, since this version can't open them.


### Added

* Flip and crop the webcam ([06ddf62](https://github.com/zivavu/OpenMosh/commit/06ddf62dc392f81b9c826f4f8796b6366dd94e22))
* Download a full backup from the old address's notice ([7b0abcf](https://github.com/zivavu/OpenMosh/commit/7b0abcffe4de1d3a492d6bdd8420baae87f514b9))


### Fixed

* Stop failed reads and other tabs from losing your work, and save edits made during playback when the tab goes to the background ([4b3d876](https://github.com/zivavu/OpenMosh/commit/4b3d876a4c83b85e3f1e2a08146175ced57bac87), [53428b2](https://github.com/zivavu/OpenMosh/commit/53428b27b47ef7a5e1489bc13df7c14a116e8255), [7c78a51](https://github.com/zivavu/OpenMosh/commit/7c78a51b76edbabfcb29daee3c3e1da7fba9d140), [79ba5da](https://github.com/zivavu/OpenMosh/commit/79ba5da3afa3d5a29421f4d279bc8d09b1f63813), [5ca5d50](https://github.com/zivavu/OpenMosh/commit/5ca5d508091cee3db94fe4e09f4fc169dca3fd04), [58de2ab](https://github.com/zivavu/OpenMosh/commit/58de2ab449c49e177a634a094c1a9ae94933a758), [d706cd9](https://github.com/zivavu/OpenMosh/commit/d706cd98d5e3cc4d76291f6584e2f8bac050f372))
* Make Ctrl+Z undo Clear sources, a detected BPM and shortening the project, and keep media added after a removal you undo ([f4cfe84](https://github.com/zivavu/OpenMosh/commit/f4cfe848b81b7039b22f64bc88cc4dffdbc9afe7), [c779611](https://github.com/zivavu/OpenMosh/commit/c779611fd5115f320d3183bf94e1fa3d67768607), [1056b3e](https://github.com/zivavu/OpenMosh/commit/1056b3eaec80edd17a9790fc54b6286e1d139987), [d3a9f63](https://github.com/zivavu/OpenMosh/commit/d3a9f633dab62e90f0a967dc7ccc80214e75f03a))
* Keep painted Masks, locked effects and mosh tweaks through presets and the mosh arrows, and stop moshes moving effects past a Mask ([3d5325e](https://github.com/zivavu/OpenMosh/commit/3d5325e2db99afd7f41312c02cef15cb26abed98), [6b71287](https://github.com/zivavu/OpenMosh/commit/6b71287601debf8e171d754f969c7d94c49a0ffc), [877a096](https://github.com/zivavu/OpenMosh/commit/877a096bd3745e8a6837b59923c8e8ff29a60eab), [1b3aacb](https://github.com/zivavu/OpenMosh/commit/1b3aacb8ce612e6f1f1b87d2160988094cfeea1e))
* Export bounced 4K clips without running out of memory, and delete an export's file when it's cancelled mid-write ([a800b07](https://github.com/zivavu/OpenMosh/commit/a800b07c287600de5e560b7c4906a4609332ef7a), [c23ead6](https://github.com/zivavu/OpenMosh/commit/c23ead62483f9750eced707d5d23805ad6568351))
* Keep an imported project's name and its songs' names, handle odd font names in project files, and turn down a backup from a newer OpenMosh ([0451aac](https://github.com/zivavu/OpenMosh/commit/0451aac81272aaf600fb1d27cf4a8dade0f2517d), [985e0e8](https://github.com/zivavu/OpenMosh/commit/985e0e8448f89000cf9c89a03238092aedac9715), [59f3fff](https://github.com/zivavu/OpenMosh/commit/59f3fff31a524ab562bdc3c00c0cb6f192b1e69e), [fc349bf](https://github.com/zivavu/OpenMosh/commit/fc349bf7925deee136a163cfb9accfb334501505))
* Turn down GIFs and 3D models that would freeze the page ([c70474c](https://github.com/zivavu/OpenMosh/commit/c70474c2eb87779071cc9f2eee4477ccf20ead3c), [a1fecb5](https://github.com/zivavu/OpenMosh/commit/a1fecb513ca660c12b08dd84d65b60c654b4eaa3))
* Show the right status for a slide's preview copy ([ed7cef0](https://github.com/zivavu/OpenMosh/commit/ed7cef024405950493956dd2be39b852e335a8de), [9a6b874](https://github.com/zivavu/OpenMosh/commit/9a6b87429a8538d2c7686e2ff3930d6f3d98834b))
* Smaller fixes to the webcam, Grid view, single mode, BPM detection and 3D Transform ([20ee53f](https://github.com/zivavu/OpenMosh/commit/20ee53fb02538a0b744b728a2a3e27c256b37ced), [82d32db](https://github.com/zivavu/OpenMosh/commit/82d32db8f7944663b8a97cebfb7c9ee1bb7cc6ba), [e14030e](https://github.com/zivavu/OpenMosh/commit/e14030ee9c2c4bdfce6b2e69783bcfd25c1774b5), [8f6a0c5](https://github.com/zivavu/OpenMosh/commit/8f6a0c57a9c81617dcd853fbc2dda87efd39690b), [5baeeb4](https://github.com/zivavu/OpenMosh/commit/5baeeb4d3f39f4b818894e6487bea16af9292bae))

## [0.9.22](https://github.com/zivavu/OpenMosh/compare/v0.9.21...v0.9.22) (2026-10-17)

You can now undo removing media from the pool with Ctrl+Z, and the file comes back with it. The timeline highlights the lane you're pointing at and the one holding the selected clip, and dropdowns have a cleaner look. Everything else is bug fixes, mostly around undo, saving, sound and text.

Saved projects open as before. An idle tab no longer saves over newer work from another tab, and a timeline that can't be read is never replaced by a blank one.


### Added

* Undo removing media from the pool ([252bed3](https://github.com/zivavu/OpenMosh/commit/252bed3b1cfedbeef1f9358c9ac06778f5f07baf))
* Highlight the hovered lane and the lane of a selected clip ([68b4f69](https://github.com/zivavu/OpenMosh/commit/68b4f69aae3e85ccd8725ce34d093a654f7fdcc1))
* Give dropdowns a cleaner look and a styled list ([6fb0e54](https://github.com/zivavu/OpenMosh/commit/6fb0e54868de70293543bc3b414646788117af48))


### Fixed

* Make Ctrl+Z step back through rolls, Clears, BPM and length changes the way you made them, even after a reload ([587e7ba](https://github.com/zivavu/OpenMosh/commit/587e7ba2f040f83e076869c98ad050927ca54dd4), [e3719c6](https://github.com/zivavu/OpenMosh/commit/e3719c6198e3a8613001487b39d9c22654b292d9), [79d4800](https://github.com/zivavu/OpenMosh/commit/79d48009567cf84e23ff66d37f13aff23fd235e7), [df04b62](https://github.com/zivavu/OpenMosh/commit/df04b622fb86a5bca07fab3715323ff6d723bba4), [b021f8d](https://github.com/zivavu/OpenMosh/commit/b021f8d64e3e6fdb217afe3a1037e8372007e2e4), [85bc99e](https://github.com/zivavu/OpenMosh/commit/85bc99e7fac0db29c54b018ca43d5062386785f1))
* Keep locked effects through presets, and mosh tweaks and auto-clip moshes through arrow steps and splits ([8692d5e](https://github.com/zivavu/OpenMosh/commit/8692d5eada77c2551ade0285956994bb346feb3f), [38e68ec](https://github.com/zivavu/OpenMosh/commit/38e68ec9db03f59111e4a4391a23556df95c3137), [593ebaf](https://github.com/zivavu/OpenMosh/commit/593ebaf7f683197a535057f7f59a268a5ff378fb))
* Save more reliably across tabs and when a tab closes ([62cbf58](https://github.com/zivavu/OpenMosh/commit/62cbf58f159474ef25e54c65834d9a7c996fd685), [aaa5201](https://github.com/zivavu/OpenMosh/commit/aaa52015af253f4a2aaf1f50b96c375a525a53f8), [6131eee](https://github.com/zivavu/OpenMosh/commit/6131eee99609f3480bab5036c86ac097f8cb8742), [7ae8636](https://github.com/zivavu/OpenMosh/commit/7ae86361ec9c268f439c8699782915b216a51a7d))
* Fix sound after Safari interruptions, in background tabs, and when songs are swapped or removed ([cf1e29c](https://github.com/zivavu/OpenMosh/commit/cf1e29c7818d153c23fd34d1f9776afb53d1a583), [133fc8e](https://github.com/zivavu/OpenMosh/commit/133fc8ebccd4b6c6b869ec7f8388130d058ad483), [863335c](https://github.com/zivavu/OpenMosh/commit/863335cd6bbae92fc329c24b7c0300edefbec063), [4736d49](https://github.com/zivavu/OpenMosh/commit/4736d49452fd73d748dd50bcc0398c73765fc73d), [cbe4037](https://github.com/zivavu/OpenMosh/commit/cbe4037defc3c43d55ca2f45edbe8d9b2fc2e8df))
* Fix fonts, text wrapping and lyric sync ([6331faf](https://github.com/zivavu/OpenMosh/commit/6331faf25925b072edf45d87be4f29dce329c60c), [2616d67](https://github.com/zivavu/OpenMosh/commit/2616d67ba23ddc74960f6e0c71401a8e27fe12b4), [3c81140](https://github.com/zivavu/OpenMosh/commit/3c81140c0d5d7be4f16a325e9cc7cc4e14fc009f), [e8c9e8e](https://github.com/zivavu/OpenMosh/commit/e8c9e8ed1a317242b92332b43d5964721bb51d62), [66bd182](https://github.com/zivavu/OpenMosh/commit/66bd182c866236741fbb5a340583e87161251ca1), [600ff80](https://github.com/zivavu/OpenMosh/commit/600ff80d66ddb8d6703db0b209c1c37a5220e87a))
* Smaller fixes across the editor, exports, drops and messages ([952bcc9](https://github.com/zivavu/OpenMosh/commit/952bcc9830e21123db9470c66c98423ce75878d5), [68c0abd](https://github.com/zivavu/OpenMosh/commit/68c0abd9003cb2ef4d46a8d36517d92db59b9701), [4733d97](https://github.com/zivavu/OpenMosh/commit/4733d972106eb868b46325b5ef2e02cef691af65), [d1702fc](https://github.com/zivavu/OpenMosh/commit/d1702fca72b8d2a569a31f1c668989fbc32e94b3), [034c39c](https://github.com/zivavu/OpenMosh/commit/034c39c557320bae08962d16d2f5cf8030d9d1bb), [1c48591](https://github.com/zivavu/OpenMosh/commit/1c485914d8c860bf1f1d683d2d781e5eb0b4060a), [ac79e10](https://github.com/zivavu/OpenMosh/commit/ac79e1000e166c39fb7e8b2ecb48216b46d40cd6), [4a6a16d](https://github.com/zivavu/OpenMosh/commit/4a6a16d1dba6001a5791a182c7c08e0a4aa2091c), [ad0e5f9](https://github.com/zivavu/OpenMosh/commit/ad0e5f9bb1daa345be6f9a1c615951cda1930204), [18a6e96](https://github.com/zivavu/OpenMosh/commit/18a6e960cbddc9eaeeb71dd84d4d66dce407ff76), [9f7dead](https://github.com/zivavu/OpenMosh/commit/9f7dead64ae4332f0770e9ae5b042bb0b80be374), [3bf5ebf](https://github.com/zivavu/OpenMosh/commit/3bf5ebffc66da52d9a7528d21693eb59e9203c5f), [3bdae99](https://github.com/zivavu/OpenMosh/commit/3bdae99d1115adaa465ae0408d6bda5801bb4953), [9a4ca40](https://github.com/zivavu/OpenMosh/commit/9a4ca408b7c997c510c7b038a69eb19ae84d2226))

## [0.9.21](https://github.com/zivavu/OpenMosh/compare/v0.9.20...v0.9.21) (2026-10-16)

Drag a thumb from the media pool onto the preview to lay it on a new lane, centred where you drop it. AVIF images open in every mode, and slideshow random mode rolls curated moshes. The editor no longer freezes when paused on a clip bouncing backward, or when the timeline holds a WebM from a browser recorder. Odd-sized GIFs and videos play in Chrome instead of showing a blank canvas, looped audio keeps playing while you drag the span, and the slideshow remembers its volume. Media without a file type opens, and HEIC photos the browser can't read are turned down up front. You're told when an image can't be read or a slide will export blank, exports stop with a reason when a video can't be read or the graphics card resets, and saving a project file counts missing songs as well as missing media.

Saved projects open as before. Slideshows now share the volume you set anywhere in the app, so one saved with its own volume opens at the shared level. Slideshows in random mode roll curated moshes, so their playback and exports look different. A GIF added from now on loses its last row or column of pixels when that side is odd; GIFs already in a project stay as they were and now play in Chrome too.


### Added

* Drag media from the pool onto the preview ([ec77914](https://github.com/zivavu/OpenMosh/commit/ec779147fe304c95b8f4c3eb80136de19b639ff0))
* Open AVIF images in every mode ([9acff07](https://github.com/zivavu/OpenMosh/commit/9acff07f86efd1424a1b940433ac8847799e759d))
* Roll curated moshes in slideshow random mode ([6b5ffe7](https://github.com/zivavu/OpenMosh/commit/6b5ffe7719b0bd0f43072df4808733788f7adc84))


### Fixed

* Stop paused bouncing clips and recorder WebMs from freezing the editor ([fe4e4d7](https://github.com/zivavu/OpenMosh/commit/fe4e4d7ce1e630cf736066c202cbd5a6b641a83b), [f56f40b](https://github.com/zivavu/OpenMosh/commit/f56f40bd3f492cf06c102e080dbd853f9812c1f9))
* Play odd-sized GIFs and videos in Chrome ([8fbf836](https://github.com/zivavu/OpenMosh/commit/8fbf836a388c20168333119d87eda6b6b055f1c5))
* Keep looped audio playing while the span moves ([312dcda](https://github.com/zivavu/OpenMosh/commit/312dcdadf9ad6d663f587393be2a3466236e2aec))
* Remember the slideshow's volume ([9eaf8a9](https://github.com/zivavu/OpenMosh/commit/9eaf8a9b6d87573e4820249fcb901a0822ff3fd8))
* Open media that arrives without a file type ([8fc204e](https://github.com/zivavu/OpenMosh/commit/8fc204efbaf474bbf1707c761409dfdf25975f40))
* Turn down HEIC photos the browser can't open, and stop offering them to slideshows ([9a05800](https://github.com/zivavu/OpenMosh/commit/9a05800cdbb4ce5333bcff837af541fb0ee8763b), [df1bbaf](https://github.com/zivavu/OpenMosh/commit/df1bbafe892f9d05c860ad0c6f5b8fec7bf479e7))
* Say when an image can't be read or a slide will export blank ([25f6424](https://github.com/zivavu/OpenMosh/commit/25f64243d68e8b888bd4c55d31a3d08a924db766), [f030f8e](https://github.com/zivavu/OpenMosh/commit/f030f8ebc9fdd3eddfbed40d36a3feaf59d661d3))
* Stop an export when its video can't be read or the graphics card resets ([9f62ddd](https://github.com/zivavu/OpenMosh/commit/9f62ddd8efc189532a1ee8b6dd29b76a37910509), [31cf8c3](https://github.com/zivavu/OpenMosh/commit/31cf8c3905cb18bc450206546de495627a18ac35))
* Count missing songs when saving a project file ([637c1ca](https://github.com/zivavu/OpenMosh/commit/637c1cac3f37951e9d75ceab34eec6320e604162))

## [0.9.20](https://github.com/zivavu/OpenMosh/compare/v0.9.19...v0.9.20) (2026-10-15)

Single edits and slideshows save to project files now, as editor projects do, and each mode has a file type of its own. Every project file and backup goes straight to your Downloads. Opening a project file shows how far along it is, and opening one you already have offers the stored project instead of a second copy. Any open that takes a while shows a loading card, a notification stays up while you point at it, the effects search finds a whole family such as warp or rgb, and a slideshow's preview plays fullscreen. Two slideshows on one song keep their own settings, Safari no longer fails a download that starts late, and the upload screen stays still when you switch modes.

Saved projects open as before, and older `.openmosh` files still open in the editor. Project files saved from now on use a newer format, so a tab still running an older OpenMosh turns them down until it updates. A slideshow saved before this keeps its song's export settings until you change them, and from then on they're its own.


### Added

* Save and open single and slideshow edits as project files, and save every project file and backup straight to Downloads ([9888421](https://github.com/zivavu/OpenMosh/commit/988842104ce754517fb46ff76dc174d372aef157), [7c2bcea](https://github.com/zivavu/OpenMosh/commit/7c2bceaa3b77468ecb561dd9859a33a09d87e91e))
* Show progress while a project file opens, and a loading card whenever opening media or a saved project takes a while ([ebcb93c](https://github.com/zivavu/OpenMosh/commit/ebcb93c438eff4b58f8e0f1a96ff1328fca977ad), [0a5a879](https://github.com/zivavu/OpenMosh/commit/0a5a8796cbf8329a6f6971fd4845ce3c09ef05f7))
* Offer the saved project when its file is opened again ([dd62dd8](https://github.com/zivavu/OpenMosh/commit/dd62dd862a991ef71456ce5409ae17646bc98374))
* Play a slideshow's preview fullscreen ([f189606](https://github.com/zivavu/OpenMosh/commit/f189606a0369fbafaa6464bd54cbc67f52a04e7b))
* Keep a notification up while the pointer is on it ([90c5ac2](https://github.com/zivavu/OpenMosh/commit/90c5ac258bcda66c76a5c5850aa379bba9a1569e))
* Find effects by their family in the effects search ([0a347ce](https://github.com/zivavu/OpenMosh/commit/0a347ce8cc097d6bf4c5c7c0e95a6317836f4990))


### Fixed

* Keep two slideshows on one song from sharing their work ([82fb506](https://github.com/zivavu/OpenMosh/commit/82fb5060bf111c985bd7801d8b31ee853a58f934))
* Keep Safari downloads from failing when they start late ([bfebb4e](https://github.com/zivavu/OpenMosh/commit/bfebb4e3b161a83fe90aaa2c1d82e25e959ba518))
* Keep the upload screen still when switching modes ([01f1e28](https://github.com/zivavu/OpenMosh/commit/01f1e2855830e65ba3aa67e0b45175cfd5129bf8))
* Name each effect's on/off switch and label more controls for screen readers ([da78d79](https://github.com/zivavu/OpenMosh/commit/da78d796ef0bd400cc97a9cce7d827b5be83fe7c), [b528ed9](https://github.com/zivavu/OpenMosh/commit/b528ed9018ff99c6d7a492b6b79ab462f781fae8))

## [0.9.19](https://github.com/zivavu/OpenMosh/compare/v0.9.18...v0.9.19) (2026-10-14)

Damaged GIFs, 3D models, project files and backups no longer freeze the page or load broken, and long animated GIFs open without running out of memory. Exports clean up after a failed start, stop on Cancel even when stuck on a video, and say when they have to leave the sound out. The editor's sound loops without a gap, long sessions use less memory, and saving a project file asks where first and confirms when it's done. Enter selects a focused clip, and the phone panel stays put when you grab it.

Saved projects open as before. Shake, Wobble and Channel Split look the same at a steady speed, but auto clips that roll a curated mosh beside a Mask roll differently now.


### Added

* Confirm when a project file is saved ([b64ca84](https://github.com/zivavu/OpenMosh/commit/b64ca843695755001073daeea7b136c39172ce3d))
* Put the open project in the URL ([bc628dd](https://github.com/zivavu/OpenMosh/commit/bc628ddc665ba16cb6f138fea307123362313c4c))
* Show keyboard shortcuts in button tooltips ([df3cb18](https://github.com/zivavu/OpenMosh/commit/df3cb1893b1cdc490420dc7d8cf82f2286718b97))


### Fixed

* Ask where to save a project file or backup before building it, and warn about missing media wherever a project file is saved ([8333e54](https://github.com/zivavu/OpenMosh/commit/8333e54fd9e6f7105daed8e12c035b2d8f3a8826), [8a5e7e4](https://github.com/zivavu/OpenMosh/commit/8a5e7e483201376c036e2c57ce5e7ef02a4d95f0))
* Turn down a damaged project file, backup or preset file instead of loading it broken, and open project files whose clip times are damaged ([238b49d](https://github.com/zivavu/OpenMosh/commit/238b49df28dc4e460ec04450943731b804f8df26), [72460b0](https://github.com/zivavu/OpenMosh/commit/72460b02917a1237a64f228494828c2919c94da5), [68b4e37](https://github.com/zivavu/OpenMosh/commit/68b4e3759c213482dcf32610ae15dc683cea81ed))
* Stop a damaged GIF, 3D model or generated image from freezing the page, and open long animated GIFs without running out of memory ([f59b86f](https://github.com/zivavu/OpenMosh/commit/f59b86fccd53163f4f9ee952e7cc5ea06fddea9f), [1681ad3](https://github.com/zivavu/OpenMosh/commit/1681ad3a04f3ef5463fa795ca97628e4513fb5ce), [a7efd7d](https://github.com/zivavu/OpenMosh/commit/a7efd7d139f8405ab8b31fc1959c85ed551e13a7), [f0246fd](https://github.com/zivavu/OpenMosh/commit/f0246fda1613e461b74497304da666e7f96c9a09))
* Keep media from a big drop when another tab clears out storage ([89abfa5](https://github.com/zivavu/OpenMosh/commit/89abfa52258c22512380a4977faaaa2012b0c934))
* Never write over a project a newer OpenMosh saved, and say that loading a backup replaces any project you already have ([2c9f1e2](https://github.com/zivavu/OpenMosh/commit/2c9f1e2b3d7bde98b3b36a691bc2d4762e1065e4), [ccc3398](https://github.com/zivavu/OpenMosh/commit/ccc3398316073072d741eaefdda71921bf8069c5))
* Keep saving a video's edits after you unload its song, and keep each slideshow's own edits when two share a song ([8bb4310](https://github.com/zivavu/OpenMosh/commit/8bb4310fc9be5a878b0bcbbba3dc460a02469b01), [ac203bc](https://github.com/zivavu/OpenMosh/commit/ac203bcbd25d70f2b0bd88b9d55c0fc95c20416e))
* Still say what an old save left out when its notice can't load ([bbac34e](https://github.com/zivavu/OpenMosh/commit/bbac34ed4b955d1422af4e6585519c4d8431d1cc))
* Refresh the offline copy when only an icon or the app manifest changes ([32452f2](https://github.com/zivavu/OpenMosh/commit/32452f2360a1410f3eee807cd64742c6ed443c62))
* Clean up when an export fails to start, let Cancel stop an export stuck waiting on a video, and say when an export has to leave its sound out ([dc1d514](https://github.com/zivavu/OpenMosh/commit/dc1d51431b4fffafd82d04f45bb3f97eb3d3ec91), [fae5510](https://github.com/zivavu/OpenMosh/commit/fae551092fd4fc348df6d60e1a8ba0819be158dd), [a8b98b3](https://github.com/zivavu/OpenMosh/commit/a8b98b3f33ee747bc92495931418e923dffaf86c))
* Loop the editor's sound without a gap at each turn ([6320191](https://github.com/zivavu/OpenMosh/commit/632019171f7e6e5ada1f7cd6846f77916d251943))
* Show a song as stopped when the browser won't play it, and load the song picked last when two picks overlap ([37a755a](https://github.com/zivavu/OpenMosh/commit/37a755a37fdc99e126961f7603847306dcc8ba7f), [1ff5fe1](https://github.com/zivavu/OpenMosh/commit/1ff5fe116ba436fdbc0e54c2317f2860c4b3a3ce))
* Run one slideshow preview after a quick stop and restart, and start audio-reactive effects fresh when the slideshow's song changes ([e80a5ab](https://github.com/zivavu/OpenMosh/commit/e80a5ab88681a08bb320bb60ad7d130724288b53), [7771e3b](https://github.com/zivavu/OpenMosh/commit/7771e3b2a54939b59c29f2942e30afdf764bc94c))
* Stop Wobble, Shake and Channel Split jumping when their speed changes; at a steady speed they look as before ([19b83bc](https://github.com/zivavu/OpenMosh/commit/19b83bc7c7d0552a5729a8533ea8d38beaa54d4a))
* Stop Masks crowding displacement effects out of curated moshes. Saved auto clips that roll a curated mosh beside a Mask will roll differently from before ([91f28bb](https://github.com/zivavu/OpenMosh/commit/91f28bb036ff3c1cb49b674fbdac65ab1e5f9653))
* Re-add a removed video without its old preview build getting in the way ([35773b7](https://github.com/zivavu/OpenMosh/commit/35773b71fd30797dc07cd1b93d3424295310847b))
* Select a focused timeline clip with Enter, keep keyboard focus inside the Add a font dialog, and let a focused dropdown keep Space in the webcam and generate panels ([47d9d98](https://github.com/zivavu/OpenMosh/commit/47d9d986e4ee2f2866f1f0cc4f3f3a8635ea96a9), [c7af934](https://github.com/zivavu/OpenMosh/commit/c7af934a2f883505cf46d08008091f6fb3fb8594), [fa1dbcc](https://github.com/zivavu/OpenMosh/commit/fa1dbccb1933f01f1aea8b0d20357f7e91416e0f))
* Stop the phone panel jumping when you grab it, and open it from the keyboard ([cf42a41](https://github.com/zivavu/OpenMosh/commit/cf42a4122874b0b9c4bbccc92c783bf87fad85df))


### Faster

* Use less memory: free the video decoders and decoded sound of media you remove, and hold fewer frames when exporting large videos ([fe3944d](https://github.com/zivavu/OpenMosh/commit/fe3944d9dca2f7d4da8ccd5215d784adab9d39dc), [4fae9c8](https://github.com/zivavu/OpenMosh/commit/4fae9c86f313a49e86178c88a88042b9ff5415d0), [06ae1ed](https://github.com/zivavu/OpenMosh/commit/06ae1edc2cefa67f3132565c16c99281b40db730))
* Stop scrubbing or editing a playing project from piling up audio work, and stop leftover work after the preview recovers from a graphics reset ([ed48bd4](https://github.com/zivavu/OpenMosh/commit/ed48bd47c865a7970a76e22f2a6b4a873d4d8f9e), [58b4c8e](https://github.com/zivavu/OpenMosh/commit/58b4c8eb1f804f1dc43d5541e383d57ac5b40251), [1a8aea5](https://github.com/zivavu/OpenMosh/commit/1a8aea58df2dc34aa5e8b893164c49707bcca668))


## [0.9.18](https://github.com/zivavu/OpenMosh/compare/v0.9.17...v0.9.18) (2026-10-13)

Shift-click now selects every clip between two, across the lanes in between, and the clip panel edits the whole selection at once: fades, transitions, volume, Bounce and placement on media clips, position, fades and style on text clips, and the link band on both. Punch on an audio link now sets what the effect follows, from the band's loudness down to just its kicks and snares, and Smoothing runs from a strobe on every hit to a slow swell. Links also hit at full strength on a drop's first kick. 3D Transform spins up to 720° a second, either way round. The demo behind the upload screen moshes a fresh batch of generated images in place of the posters, blending each into the next. Project files keep the output size, fps and take length now, and a project no longer loses its output size when it reopens.

Saved projects open as before, but audio links with the same Smoothing and Punch move differently now, so check any you tuned by ear. Project files saved before this release carry no output settings and open as they did.


### Added

* Edit every selected media or text clip at once ([f3cc4bc](https://github.com/zivavu/OpenMosh/commit/f3cc4bc3de3f1d2f845f98a953412c5a81bfbe08), [0863b43](https://github.com/zivavu/OpenMosh/commit/0863b43b4897ec9cb7b8125404732713ae3ed3f1))
* Shift-click selects clips across lanes ([ec495c1](https://github.com/zivavu/OpenMosh/commit/ec495c1f26ab2faec4121669ad8f5588834b782b))
* Choose whether an audio link follows a band's loudness or only its hits with Punch, and swell it with high Smoothing ([fe01809](https://github.com/zivavu/OpenMosh/commit/fe0180908548dfafd739a8d59b8014ff73546799))
* Spin 3D Transform up to 720° a second, in either direction ([29f3aa9](https://github.com/zivavu/OpenMosh/commit/29f3aa9c3ca24264d4559170607e9b9d7803fd8c))
* Mosh generated images in the upload screen's demo ([688f6ad](https://github.com/zivavu/OpenMosh/commit/688f6adcb62b2cba7f8463f87dffd624a0495370))


### Fixed

* Keep a project's output size when it reopens, and save it with the fps and take length in project files ([7681489](https://github.com/zivavu/OpenMosh/commit/76814892e689f916a9fe401971a38253018724c9), [55a081d](https://github.com/zivavu/OpenMosh/commit/55a081d3c102ff1a79a04ec076de4fe74053d703))
* Make audio links hit on the kick, from a drop's first beat ([c146016](https://github.com/zivavu/OpenMosh/commit/c146016a32aff4527437bc0bf92beb2c27293f2f))
* Set the link band on every selected clip ([e172ded](https://github.com/zivavu/OpenMosh/commit/e172ded598d3a0f2f8f3a40f66114920ede72d2f))
* Stop the editor preview going blank once its media loads ([b40626f](https://github.com/zivavu/OpenMosh/commit/b40626fd6b06e1d49e88a4edacc2b9fd0fa81228))
* Put opened media on the timeline when browser storage won't save the song ([5d6aa3a](https://github.com/zivavu/OpenMosh/commit/5d6aa3a8475d46b98a5c2680bc25016d44846fde))

## [0.9.17](https://github.com/zivavu/OpenMosh/compare/v0.9.16...v0.9.17) (2026-10-12)

The Generate panel has three new generators under Drawn. Cutout stacks layers of cut paper with soft shadows, Attractor piles millions of points from strange attractors and fractal flames into glowing filaments, and Ink traces strokes through a flow field as fine strands or brush marks. All three can leave the background transparent, so you can lay them over footage, and switching a batch between Solid and Transparent keeps the same images. Voronoi and Stripes are gone from the panel. A cohesive Mix now picks a different generator each time instead of always landing on the same one, and the panel shows which option is selected. The poster demo is back behind the upload screen.

Saved projects open as before. Images already made with Voronoi or Stripes still redraw at the project's size; only new batches can't use them.


### Added

* Generate paper cutouts, attractors and ink strokes, on a solid or transparent background ([2bddd95](https://github.com/zivavu/OpenMosh/commit/2bddd95b9492017de750fade0bc11ac6ac06199b), [683f1f0](https://github.com/zivavu/OpenMosh/commit/683f1f08d7446d1c670fbca293d6cfe667957ad9))
* Keep the same images when a batch switches between a solid and a transparent background ([14da47e](https://github.com/zivavu/OpenMosh/commit/14da47e3a13def403befa3d9413d1b6b6a2ee371))
* Bring back the poster demo behind the upload screen ([d20e163](https://github.com/zivavu/OpenMosh/commit/d20e16366aad3e24d0fa53dcb96e309a59144563))


### Removed

* Drop the Voronoi and Stripes generators. Images already made with them still redraw at new sizes ([e0a034d](https://github.com/zivavu/OpenMosh/commit/e0a034d9f9c19ce36b1ac6e42aef920c8fc20ba9))


### Fixed

* Pick a different generator for each cohesive Mix, instead of always the same one ([c4279df](https://github.com/zivavu/OpenMosh/commit/c4279df7d601d3d038494a08b04f4a7d62bb8426))
* Keep showing generator previews after one fails to draw ([9ceae43](https://github.com/zivavu/OpenMosh/commit/9ceae43ecfced7bc8ccfdfb2e52976c026e41cdd))
* Show which option is picked in the Generate and Webcam panels ([97e1cfe](https://github.com/zivavu/OpenMosh/commit/97e1cfea166edcb212c98f67911b7ea7b1314c52))
* Give Mix its own group in the Generate panel, apart from the fields ([4bcfbf2](https://github.com/zivavu/OpenMosh/commit/4bcfbf2a1a300118d67059503eb8136af8e80297))
* Center timeline row labels beside their icons ([98bde39](https://github.com/zivavu/OpenMosh/commit/98bde39e633e167686facd3a3909d84d6099eb8b))
* Give the chroma key's Reach toggle room for its labels ([e6b1d16](https://github.com/zivavu/OpenMosh/commit/e6b1d160b4439cdce3e09239ff992dc2a0e7cf42))
* Stop the home screen's bottom bar covering things on phones ([09c97a9](https://github.com/zivavu/OpenMosh/commit/09c97a92dcd35e7848a947d76dd2974c4be4bb9a))

## [0.9.16](https://github.com/zivavu/OpenMosh/compare/v0.9.15...v0.9.16) (2026-10-11)

This one is mostly fixes. An export no longer hangs when the encoder drops a frame, and the page asks before you leave one half done. Editing a big video in Single mode no longer copies the whole file into browser storage on every autosave. A project whose media you cleared stays on the list and opens again, and SVGs open from the start screen. While a dialog is open, the arrow keys, Space and Delete no longer reach the timeline behind it. Removing a song from the library now tells you how many other projects use it.

Saved projects open as before, with one change in behaviour: removing the open project's song from the Editor's library takes its clips off the lanes instead of moving them onto the next song. An older tab also leaves a project saved by a newer OpenMosh alone rather than saving over it.


### Fixed

* Finish exports when the encoder drops a frame, instead of hanging ([87e4f8c](https://github.com/zivavu/OpenMosh/commit/87e4f8cd20e4caa6d91788e1585553da3f46b8a8))
* Ask before leaving the page mid-export ([83cff20](https://github.com/zivavu/OpenMosh/commit/83cff20ae58d2bc47ddd66ab592f7db726d59596))
* Keep listing projects whose media was all cleared, and open them again ([ef28ef4](https://github.com/zivavu/OpenMosh/commit/ef28ef4a2394c104ef5bd166d6aa97ec48a92650))
* Keep the arrow keys, Space, S and Delete from reaching the editor while a dialog is open ([735af1f](https://github.com/zivavu/OpenMosh/commit/735af1ff0b043004d4f5724f5aa32b9448793f3e))
* Warn before removing a song other projects use. Removing the open project's song in the Editor takes its clips off the lanes instead of moving them to the next song ([f80757d](https://github.com/zivavu/OpenMosh/commit/f80757dd34aa5201ca168ae624d5eb9dab356179))
* Open SVGs from the start screen in Single and Editor ([853234d](https://github.com/zivavu/OpenMosh/commit/853234defc5609362cf1bcad8b30544ed0b58ba0))
* Stop a failing SVG redraw from freezing the page ([eb2c379](https://github.com/zivavu/OpenMosh/commit/eb2c379906617dd55ce60f977f83b43d21421ed8))
* Say when a dropped file is already in the pool, instead of calling it undecodable ([81dbac7](https://github.com/zivavu/OpenMosh/commit/81dbac713125d5058f1aae7012f9c35fa10cd65f))
* Leave a project saved by a newer OpenMosh alone instead of saving over it ([9e5303c](https://github.com/zivavu/OpenMosh/commit/9e5303cc1fc92cd865163299b6c4a4ba393b6f30))
* Stop a cleanup in another tab from deleting media a backup or project file is still restoring ([6391111](https://github.com/zivavu/OpenMosh/commit/63911116314f5c959934f803c2f179873249fb66))
* Clear old export files from browser storage ([3dd8e23](https://github.com/zivavu/OpenMosh/commit/3dd8e23ad2966f47719c31882e4b20d0469ae8bc))
* Load presets when one of them is damaged ([11968fa](https://github.com/zivavu/OpenMosh/commit/11968fa49af15bebd665b4cb40f2bfb1b9e62f3c))
* Say Editor and project, not Sequence and song, in messages ([f0c68fb](https://github.com/zivavu/OpenMosh/commit/f0c68fb3f558bb790dd7673b375e78359b536264))


### Faster

* Save Single and Slideshow edits without copying their media into storage again on every autosave ([8b96193](https://github.com/zivavu/OpenMosh/commit/8b96193a5a7c33605e2ac9f93f95c37d2bc91760))

## [0.9.15](https://github.com/zivavu/OpenMosh/compare/v0.9.14...v0.9.15) (2026-10-11)

The big one is bouncing video clips. Tick Bounce on a clip and it plays to the end, then backward to the start, then forward again, and its sound follows along. Stylize Glitch and Resize Glitch can sync to the beat much faster now, and you can drag an effect in the chain by its name or number instead of hunting for the grip. On phones, audio-reactive effects land in time with the sound. The editor also got a round of playback fixes: adding media no longer stops playback, a paused video layer no longer goes blank, and detached video sound doesn't loop by itself anymore. There's a new About page too, and an Instagram link next to YouTube.

Two changes affect saved projects. Stylize Glitch boxes now grow from their centre, and detached sound that used to loop plays once until you turn Loop on.


### Added

* Add an About page ([b375895](https://github.com/zivavu/OpenMosh/commit/b375895fdc8c222c41b7bd9762c00cc433f43d63))
* Bounce video clips: they play to the end, then backward to the start, and round again ([6b5abb2](https://github.com/zivavu/OpenMosh/commit/6b5abb24fa04643e1563a360000ce94d52997885))
* Drag effects by their name or number ([c9e4f8b](https://github.com/zivavu/OpenMosh/commit/c9e4f8ba1362a156d752a7b2b1ec79b88663ac2e))
* Link the Instagram account beside YouTube ([273599a](https://github.com/zivavu/OpenMosh/commit/273599af229e6df42fe33920ce9d7811ded1966a))
* Sync Stylize Glitch and Resize Glitch at up to 32 rolls a beat ([bde5c48](https://github.com/zivavu/OpenMosh/commit/bde5c486760959eb644e44942a7b85136318712e))


### Fixed

* Grow Stylize Glitch boxes from their centre, so saved projects that use it look a little different ([2fc0aae](https://github.com/zivavu/OpenMosh/commit/2fc0aaec52ebc538674b6f46e0965ef655740d11))
* Keep audio-reactive effects in time with the sound on phones ([e4ea047](https://github.com/zivavu/OpenMosh/commit/e4ea047080aeb0c5ef577aad638a495483939143))
* Keep paused video layers from going blank ([c83f80d](https://github.com/zivavu/OpenMosh/commit/c83f80d975e0f0b51c5b757cdbad9d9f7d4033f6))
* Keep the editor playing when you add media ([2a85046](https://github.com/zivavu/OpenMosh/commit/2a8504651941618d07bf71c24ffa1abc8d5ea21c))
* Play detached video sound once unless Loop is on. Detached sound in saved projects that used to loop now plays once, so turn Loop on to keep it looping ([59700b8](https://github.com/zivavu/OpenMosh/commit/59700b8fb4cc60e2cc2a1d7ef434efddbc22e7eb))
* Show the full focus ring on the media rail's add button ([569fc37](https://github.com/zivavu/OpenMosh/commit/569fc376d87d0b1f66a585739891b1df1e57f92a))

## [0.9.14](https://github.com/zivavu/OpenMosh/compare/v0.9.13...v0.9.14) (2026-10-10)

This release is mostly about lanes in the editor. You can copy a media lane from its header, drag audio lanes into a new order, and paste clips under the pointer. A new lane goes in next to the one you last clicked. The eraser now paints with the Mask's brush and has a Softness slider.

### Added

* Copy a media lane, with its clips and effects, from its header ([b497051](https://github.com/zivavu/OpenMosh/commit/b49705193d5845a85e90ccc58742ea7feac7c722))
* Drag audio lanes to reorder them ([eb94005](https://github.com/zivavu/OpenMosh/commit/eb94005f3c638469cf1fe00c1e98da0a2ebc0862))
* Add a new lane next to the one last clicked, and scroll a new media lane into view ([87296dd](https://github.com/zivavu/OpenMosh/commit/87296dd3ce826724657299ee36b7a32fc3e8e535), [ac14aba](https://github.com/zivavu/OpenMosh/commit/ac14aba00dfcc403ef2ab3b765f6bd047e76901c))
* Paste clips where the pointer is ([b953a58](https://github.com/zivavu/OpenMosh/commit/b953a586c3039ca04c74a2650570a30a2adfd18c))
* Scroll the lanes when a dragged clip nears their top or bottom ([13b1122](https://github.com/zivavu/OpenMosh/commit/13b112279457dac3dd0eae0972e7b192b7216502))
* With a mouse, a lane's controls show only while you hover its header. A media lane's solo switch now sits next to its eye. ([ccf8920](https://github.com/zivavu/OpenMosh/commit/ccf89202c5df94f1f8b3ce1e2f8df5ef3bdf7138), [fe59d2e](https://github.com/zivavu/OpenMosh/commit/fe59d2ef1224c477a5295eefa32a861f47f540b1))
* Give the eraser the Mask brush and a Softness slider ([6a0f0e5](https://github.com/zivavu/OpenMosh/commit/6a0f0e5edf6b9496704e7180bee869636d393069))
* Mix more effects into the upload demo ([271f90a](https://github.com/zivavu/OpenMosh/commit/271f90a46d48994b7946b5a30d210ee6ce47354d))
* Show a moshed 404 page for broken links ([2af17c2](https://github.com/zivavu/OpenMosh/commit/2af17c2ad44597861e18aaf7205bf6c186a8a26b))


### Fixed

* Detach the sound of every selected clip, not just one, and keep a pasted clip silent if its sound was detached ([d12c1fd](https://github.com/zivavu/OpenMosh/commit/d12c1fdc7150d1af72c734b06855eb36be4ce401), [d2336cc](https://github.com/zivavu/OpenMosh/commit/d2336cc0206e1035b38794d56b779bb98b22c8be))
* Hide a lane's mute button once its video sound is detached ([93d35a0](https://github.com/zivavu/OpenMosh/commit/93d35a0d8e01f2694a668f013cae652bb92c5f9d))
* Make the Mask brush softer, and equally soft at any speed ([82b11a0](https://github.com/zivavu/OpenMosh/commit/82b11a03d303db1851db5fca0b656f9b93d689a8))
* Show a Mask's area while editing only when Show area is on ([45f1f8a](https://github.com/zivavu/OpenMosh/commit/45f1f8a922c994870ba98ac557a7ba7af83fa110))
* Hide the demo dolphin fully before its leap restarts ([9eab4e4](https://github.com/zivavu/OpenMosh/commit/9eab4e4c54b0aa1fc3d5a995e58cea5f8a5bc8e4))

## [0.9.13](https://github.com/zivavu/OpenMosh/compare/v0.9.12...v0.9.13) (2026-10-09)

This release is mostly about 3D. The editor opens PLY files, point clouds and Gaussian splats, and GLBs compressed with Draco or meshopt. Models show all their textures, play their blend shapes, and let each clip pick which of the file's animations it plays. SVGs come in as image layers that stay sharp at any output size. On the timeline, the project now grows at its start as well as its end, and trimming an audio clip's start works as it does in a DAW.

### Added

* Open PLY files: meshes, point clouds and Gaussian splats. GLB point clouds and triangle strips open too. ([03133a4](https://github.com/zivavu/OpenMosh/commit/03133a4759290c9e7b11918b6a953a61163485cb), [3908c7e](https://github.com/zivavu/OpenMosh/commit/3908c7ebcfda97ce18c7886a610ea0c04ae7d131))
* Open GLBs compressed with Draco or meshopt ([3600237](https://github.com/zivavu/OpenMosh/commit/360023710ed8f11fdd9c540c369950e535eadc99))
* Show every texture a GLB or FBX model carries, not only the first ([16e379e](https://github.com/zivavu/OpenMosh/commit/16e379e21e45c93a2a131547cfe74948c3b7d6f8))
* Pick which of a model's animations each clip plays ([c6732d1](https://github.com/zivavu/OpenMosh/commit/c6732d11b4244b0333739a2746ad8b9f70c00788))
* Play blend-shape animation in GLB models ([f1a91eb](https://github.com/zivavu/OpenMosh/commit/f1a91eba2a04b7c4bd93bc0f9748bd31e4bd20d2))
* Add SVGs as image layers that stay sharp at any output size ([00db876](https://github.com/zivavu/OpenMosh/commit/00db8763e01fb083a366b086531c238cb027df0a))
* Drag a clip, or its start edge, past the start of the project to add time there, the way dragging past the end already did. Fit now trims empty time at the front too. ([bb4e0d2](https://github.com/zivavu/OpenMosh/commit/bb4e0d26cb23957fa49a289f5115d2abbd72d15c), [2406f7a](https://github.com/zivavu/OpenMosh/commit/2406f7a36a81e903c48730f4183bbaf70b332471))
* Trimming an audio clip's start keeps its sound where it is: the edge uncovers or hides the sound instead of sliding it ([77e6bb0](https://github.com/zivavu/OpenMosh/commit/77e6bb0f6984c3ce4b260176867f2c03f69bc5d1))
* Measure the BPM from a video's sound ([d228725](https://github.com/zivavu/OpenMosh/commit/d22872598d41c08e0ec204cbe1946172b992800a))
* Attach a video's sound back to its clip ([8692cf3](https://github.com/zivavu/OpenMosh/commit/8692cf3da33050451d6d1f37b15d670eba66dea2))
* Set every audio link's band at once ([2575472](https://github.com/zivavu/OpenMosh/commit/25754729d7abc6335a64ee763146faf5abfac9c0))


### Fixed

* Line up textures on GLBs that shift their texture coordinates, as files packed with gltfpack do ([beb74c0](https://github.com/zivavu/OpenMosh/commit/beb74c0e27a2b99018a25c50e0d5c4ad5fb2f44c))
* Show see-through images on a checkerboard in the media pool, so a dark logo no longer comes out as a black square ([ebc125c](https://github.com/zivavu/OpenMosh/commit/ebc125c278de4adb7cddcd97389cab17591cb332))
* Zoom out smoothly when a drag grows the project, and keep the scrollbar inside its track ([cbb4c34](https://github.com/zivavu/OpenMosh/commit/cbb4c3475b384ef64a79cc75f7c75ff63b3ae41a))
* Keep the chosen aspect ratio selected after closing settings ([5e0b633](https://github.com/zivavu/OpenMosh/commit/5e0b633e677d442d3ab9dd9c3a79df0479558625))
* Resize as you type in the size fields ([331e681](https://github.com/zivavu/OpenMosh/commit/331e6813dfa421e10a34b74ab89f81a1c2b2b21c))

## [0.9.12](https://github.com/zivavu/OpenMosh/compare/v0.9.11...v0.9.12) (2026-10-08)


### Added

* Auto clips run their own effect chain after the mosh, and you can edit it. In older projects an auto clip keeps only its locked effects and Masks, which is all it ever showed. ([16d3d2e](https://github.com/zivavu/OpenMosh/commit/16d3d2e996b50d1b482727e7fc68abc69a58eae3))
* In Chrome and Edge, Esc clears the selection before it leaves fullscreen. Hold Esc to leave straight away. ([0e84a7f](https://github.com/zivavu/OpenMosh/commit/0e84a7f6cfc78664867bc8eedefb6bb5643eb1fb))
* Tell you what an old save lost when it loads ([ad62acd](https://github.com/zivavu/OpenMosh/commit/ad62acd5d4836db133fb0008b4748db305bac2a2))


### Fixed

* A Mask on a media clip no longer snaps the clip to the middle of the frame, and its shape and Invert work again. ([88772ff](https://github.com/zivavu/OpenMosh/commit/88772ffc1d5e4f18f9c0128c49d4d143282375b7))
* Keep this browser's presets when loading a backup ([0487459](https://github.com/zivavu/OpenMosh/commit/048745952dca1dc5bdd2227d62558be124d33867))


### Faster

* Soloing a media lane no longer slows the preview down. ([727bfb3](https://github.com/zivavu/OpenMosh/commit/727bfb3b1ee2271180c658f1be6d37977a13fdf5))

## [0.9.11](https://github.com/zivavu/OpenMosh/compare/v0.9.10...v0.9.11) (2026-10-07)

This release rebuilds Audio Bars and the way effects follow the music. It also adds a backup: the storage button on the start screen saves every project, preset and setting to one file, which you can load in another browser.

Exports made since 0.9.1 reacted to noise instead of the music, so an exported video's Audio Bars and audio-linked effects didn't match the preview. Export them again to get what the preview shows. Audio Bars in saved projects keep their settings but look different. Effects linked to the music now measure each moment against the whole song, so a quiet intro moves them less than a drop.

### Added

* Back up every project, preset and setting to one file and load it in another browser ([32eb7ec](https://github.com/zivavu/OpenMosh/commit/32eb7ec017e632d2dd9a53314076f38f40e65a6b))
* Spread Audio Bars across the song's range and add falling peaks ([5cba654](https://github.com/zivavu/OpenMosh/commit/5cba654c159e4d3146e2e1d6ff337fc37fc4894e))
* Keep a song's quiet parts quiet in audio links and Audio Bars ([beed0fa](https://github.com/zivavu/OpenMosh/commit/beed0fa65804929d3fd7bced7c6d3223377e5b15))
* Open the editor without a song ([a932abd](https://github.com/zivavu/OpenMosh/commit/a932abd22c11e604b8f7014d0760a5e034954dc8))
* Drag an effect into or out of the live group to switch it ([44bbb47](https://github.com/zivavu/OpenMosh/commit/44bbb4725742d430bc64d8bc2e0e31a641221f48))
* Save the slideshow's frame with Ctrl+S ([6bbfdf8](https://github.com/zivavu/OpenMosh/commit/6bbfdf8798d7bc4f94d55d93b0cb1037a86ec660))
* Keep Audio Bars out of the effect list and moshes until there's music, and out of curated moshes ([9488490](https://github.com/zivavu/OpenMosh/commit/9488490e00159169f388c9e3340d2bd4d2910c46), [5956eb4](https://github.com/zivavu/OpenMosh/commit/5956eb493f56e9bb271589b764191c2dd03ba992))
* Hide effects' beat Sync until there's a song to sync to ([3e6c8db](https://github.com/zivavu/OpenMosh/commit/3e6c8db12a9772774f6637e6bb3930dc8994f06b))
* Try a sample with 5 images in the editor and 20 in a slideshow ([5b2f90b](https://github.com/zivavu/OpenMosh/commit/5b2f90b8f8f3b1c01193dd5f016145a7e3a4e02a))
* Warn Firefox users that playback and export run slower ([9f72383](https://github.com/zivavu/OpenMosh/commit/9f723838ae4da0ab3889ff7fbc9909245793928a))

### Fixed

* Make exported videos react to the music like the preview ([568e95b](https://github.com/zivavu/OpenMosh/commit/568e95bf30f7707ba809903416c9d680662a31b0))
* Keep loud bass moving in Audio Bars and audio links ([01e2884](https://github.com/zivavu/OpenMosh/commit/01e288409285c3191acf49550eeecf32ca0e5be3))
* Keep the first project when the same file or song is uploaded again ([8d75f03](https://github.com/zivavu/OpenMosh/commit/8d75f034bbe5b37a07ca67499d4393f7c0a877fb))
* Save the editor's frame instead of a black image ([e4c80cd](https://github.com/zivavu/OpenMosh/commit/e4c80cdf9aac5e21944ae082b6cec2487faae871))
* Show notifications again ([4941f1e](https://github.com/zivavu/OpenMosh/commit/4941f1ee01eeb60051a1ea6b0f01215f9e3dd884))

## [0.9.10](https://github.com/zivavu/OpenMosh/compare/v0.9.9...v0.9.10) (2026-10-07)

This release reworks several effects ahead of 1.0. Glow, VHS, Insta Color, Bulge and Jitter look different, Slices has an Angle slider, and Polar is gone.

Older projects keep their settings, but some of them now look different. Glow's Cutoff runs the other way: a low value lights up less of the picture. Saved chains lose Polar. Kaleido mirrors the top half of the frame. VHS static comes and goes in bursts, Insta Color's filters keep their names with new grading, and Bulge is gentler at middle amounts. Slices set to Horizontal open at 0° and Vertical at 90°. Jitter's Speed slider now sets how fast it jitters.

### Added

* Give Glow a soft, colourful halo ([61d7a0e](https://github.com/zivavu/OpenMosh/commit/61d7a0ee437148c523044f2611549e826f5211ae))
* Make VHS static flicker in random bursts ([07bed17](https://github.com/zivavu/OpenMosh/commit/07bed17d238d51ebb94d683ea2acf1fdd1d4e148))
* Rebuild Insta Color's filters with smoother, cleaner grading ([33abb76](https://github.com/zivavu/OpenMosh/commit/33abb769dd1d27093386ee8133321aa4723d9125))
* Make Jitter fray the image in random, drifting patches ([d4ddd4b](https://github.com/zivavu/OpenMosh/commit/d4ddd4b23e4a5aa3a100208c13ceb895f4b3e041))
* Replace Slices' direction with an Angle slider ([a151de7](https://github.com/zivavu/OpenMosh/commit/a151de7525ce07fa354f8a169ac09144c239da40))
* Add Feather to Circle Warp ([89ddbef](https://github.com/zivavu/OpenMosh/commit/89ddbefa9c46bc65fc69c81f249066668e43b0cd))
* Add Position X and Y to 3D Transform ([24ddda3](https://github.com/zivavu/OpenMosh/commit/24ddda3525beaa13ca6c2983eb16c5f8740346cc))
* Remove the Polar effect ([c6b6183](https://github.com/zivavu/OpenMosh/commit/c6b6183c02a16430462cfd6629c5e1d7a99ec67a))

### Fixed

* Stop Bulge smearing into rays at high amounts ([38ab14d](https://github.com/zivavu/OpenMosh/commit/38ab14d8d340ae763f774fb0942fe361398f1941))
* Mirror Kaleido from the top half of the frame ([31a6931](https://github.com/zivavu/OpenMosh/commit/31a6931aa817082d2c1db11193a1e94454e1d730))

## [0.9.9](https://github.com/zivavu/OpenMosh/compare/v0.9.8...v0.9.9) (2026-10-06)

The new Mask effect limits effects to part of the picture. It started as a feature request ([#44](https://github.com/zivavu/OpenMosh/issues/44)). Edit Media's background key now matches colors the same way the Mask does.

A key saved in Edit Media keeps its colors and points, but its old Threshold, Brightness range and Smoothing settings go back to the new defaults, so it may need retuning.

### Added

* Limit the effects above a Mask to one area: an ellipse, a rectangle, a gradient, a brightness range, a brush painting, picked colors or a black-and-white image ([1636f73](https://github.com/zivavu/OpenMosh/commit/1636f73fa0ba1d7c98d5d23175b60d81f28f7865), [97ce107](https://github.com/zivavu/OpenMosh/commit/97ce10783ad3ba961fb46b897834cc2e6d6abcda), [bfb4f33](https://github.com/zivavu/OpenMosh/commit/bfb4f3318a96543bcff02375f62637ac8045ddee), [e14f2e9](https://github.com/zivavu/OpenMosh/commit/e14f2e9cd5101973dc97dc9898117435b168145f), [d8033c2](https://github.com/zivavu/OpenMosh/commit/d8033c2c2fa7a809ad167014f259fd48015446b1), [a9f3e36](https://github.com/zivavu/OpenMosh/commit/a9f3e36d1cd758adfa99778d3315cacee5c60af5), [61c1869](https://github.com/zivavu/OpenMosh/commit/61c18695ec648cd4258f76081267ee12f26443f9), [3ebe4e7](https://github.com/zivavu/OpenMosh/commit/3ebe4e750180e6df13727d8a1f564c9ae1679fbe), [dc0aa61](https://github.com/zivavu/OpenMosh/commit/dc0aa6115ae5db29ab5bd14fb42e98195e23b617))
* Move, resize and rotate Mask shapes and images on the preview ([f3bb1dd](https://github.com/zivavu/OpenMosh/commit/f3bb1ddaa4c7323d3a3b6e8ddc5ac8edbb4849d7), [ec95bda](https://github.com/zivavu/OpenMosh/commit/ec95bda8e1d018ca15e85d382063f225d082d898))
* Feather a Mask's brush painting after you paint it ([ef0e252](https://github.com/zivavu/OpenMosh/commit/ef0e2523c4c83379c1ffad63ec12a52c7fab5d35))
* Pick a Mask's colors on the preview, drag them around, and limit a color to the patch it was picked in ([60e35e6](https://github.com/zivavu/OpenMosh/commit/60e35e6ed750bc488cfaeac852f64f9179e06b91), [18de2d8](https://github.com/zivavu/OpenMosh/commit/18de2d8b86ae08a10de0249b19dbae7a6b801539), [a0d84a3](https://github.com/zivavu/OpenMosh/commit/a0d84a3af7888197e4823304cb4874c906c8312e), [bab32fa](https://github.com/zivavu/OpenMosh/commit/bab32fa1dd7d67323fd9287080737f757fa93807))
* See what each Mask color selects, and switch colors off ([163c2c7](https://github.com/zivavu/OpenMosh/commit/163c2c78feba0eea5af15bd9b69b6b9786c67ac2))
* See a Mask's area while you change it ([73734fb](https://github.com/zivavu/OpenMosh/commit/73734fb9769c73d5f67ddecb5756ce253efbecf7), [b79ed80](https://github.com/zivavu/OpenMosh/commit/b79ed80bb11e07558dfdfc7a924a1b0a61f4efad), [7e75852](https://github.com/zivavu/OpenMosh/commit/7e758523a0156d5a995c25b008afe29b5e023dc8))
* Key media in Edit Media by color like the Mask does: drag points on the preview, set their range, switch them off and preview one at a time ([cc02492](https://github.com/zivavu/OpenMosh/commit/cc0249252ff00998bc4b7eef28c74f4967f66129), [b0110b5](https://github.com/zivavu/OpenMosh/commit/b0110b5154019fc1113edb428eda807bfc4a9696), [736d203](https://github.com/zivavu/OpenMosh/commit/736d203934342654160c5270341af09791e7470a), [fb6de55](https://github.com/zivavu/OpenMosh/commit/fb6de553cf3eacb8f4d2e06d5225f19eca852519))
* Delete the selected key point with the Delete key ([3d9c586](https://github.com/zivavu/OpenMosh/commit/3d9c5863b77494551a094dff09d58f573ca7ff74))
* Turn off the selected layer's highlight in settings ([4cfd38f](https://github.com/zivavu/OpenMosh/commit/4cfd38f8df1973dd93dc362e696581900202eb9c))
* Hide the layer outline while editing a Mask ([756171d](https://github.com/zivavu/OpenMosh/commit/756171d3a6bd55599b97bccdfd6952ae89781acd))

### Fixed

* Keep the key's Whole frame and Connected buttons the same size ([5134583](https://github.com/zivavu/OpenMosh/commit/5134583a7904c5e2a30d4d752e61c4eed417a0ec))

## [0.9.8](https://github.com/zivavu/OpenMosh/compare/v0.9.7...v0.9.8) (2026-10-04)

OpenMosh now lives at [openmosh.com](https://openmosh.com/). Projects saved on open-mosh.vercel.app stay in your browser at that address, which keeps working: save them to files there, then open the files on the new site.

### Added

* Turn smaller previews of large videos off for every project, in the Mosh settings ([fdc1d39](https://github.com/zivavu/OpenMosh/commit/fdc1d39095b157a3d0b8d6b84a4442bd45ba41a0))
* Drag songs from the library onto audio lanes ([40f79f3](https://github.com/zivavu/OpenMosh/commit/40f79f38b0bfb94256f0d717aa89145aee0db3e1))
* Move and trim clips selected across lanes together ([ff0fe14](https://github.com/zivavu/OpenMosh/commit/ff0fe14cbe4fca310640949507822a076abc18cd))
* Set a video's speed from its media clip ([cb5c752](https://github.com/zivavu/OpenMosh/commit/cb5c752e396af684a86c731463883c487b5326ad))
* Rename and delete projects from the editor drawer ([0c9dfa7](https://github.com/zivavu/OpenMosh/commit/0c9dfa715484b9c1767e46b7e976b2f2a17aa65e))
* Step the resize width and height with the arrow keys ([587352c](https://github.com/zivavu/OpenMosh/commit/587352c66702966aa4bb39a316d189a4e4327b62))
* Explain why a 3D model can't be used ([b3d3c27](https://github.com/zivavu/OpenMosh/commit/b3d3c276bc09bffb3e35a040699a9b7462a39811))
* Show where a WebM export will play ([a95c963](https://github.com/zivavu/OpenMosh/commit/a95c963853ea446aa2ccb55f585d306d27160c06))
* Media layers are now called media lanes ([dac26a5](https://github.com/zivavu/OpenMosh/commit/dac26a5bd29d7e919823b8bac2053fbc8ce473da))
* Point visitors on the old address to openmosh.com ([b8025c3](https://github.com/zivavu/OpenMosh/commit/b8025c369403592d0bf9265380804fc8f1243b23))

### Fixed

* Switch to the smaller preview copy once it's ready ([272de06](https://github.com/zivavu/OpenMosh/commit/272de0615a52e0515d901d247ef57c92e58347f8))
* Turn a video's smaller copy on or off from the media rail ([f3452f0](https://github.com/zivavu/OpenMosh/commit/f3452f008bcf5882b6527ab46652c3e5e27fb653))
* Say so when the browser won't save your media ([8604e44](https://github.com/zivavu/OpenMosh/commit/8604e44ce42cf19a62c86905af7246d07a565081))
* Hold playback until the media has loaded ([cd26dea](https://github.com/zivavu/OpenMosh/commit/cd26deaa806353388b1c9fc9a669bafa8d2d1ce9))
* Open projects at their own aspect ratio ([4dce2e4](https://github.com/zivavu/OpenMosh/commit/4dce2e463b6e0508d0647851e7c59e80a3a18d2f))
* Line the export span up with the timeline ([8e5efb5](https://github.com/zivavu/OpenMosh/commit/8e5efb538748bff1d80afd5637f03ba262390524))
* Keep Spin Axis steady while Spin follows the music ([6953308](https://github.com/zivavu/OpenMosh/commit/695330899491da72aa67e4fad1f87a101d543ca8))
* Keep 3D models sharp on a wide perspective ([ac3372d](https://github.com/zivavu/OpenMosh/commit/ac3372df917a88b90496cbdb5cc8c58813b18071))
* Show the colours of vertex-coloured GLB models ([7dc11d1](https://github.com/zivavu/OpenMosh/commit/7dc11d1e6b74d8bcfe57a74a01b5f5bb135170e0))
* Scroll the effect list up and down while dragging an effect ([94cc7eb](https://github.com/zivavu/OpenMosh/commit/94cc7eb6c5328f33b0a5016b091cbab54f251c1d))
* Cut long clip names short in the clip bar ([5080170](https://github.com/zivavu/OpenMosh/commit/50801706223d6474a833bc67df9b862b363dc6c2))
* Show the selected media's whole outline in the rail ([40c6fd4](https://github.com/zivavu/OpenMosh/commit/40c6fd42bbb96bed515450a3df6c8035d9a75ed3))

### Faster

* Download fonts only when text needs them ([f726f28](https://github.com/zivavu/OpenMosh/commit/f726f28de1225ddb587b31c9456f2001e5740b1f))
* Keep many 3D models smooth in the editor ([e3a694c](https://github.com/zivavu/OpenMosh/commit/e3a694cec4f9dccfe378ec38c8ab3034b6c67a59))

## [0.9.7](https://github.com/zivavu/OpenMosh/compare/v0.9.6...v0.9.7) (2026-10-03)


### Added

* Report a crash straight from the error screen ([1f3546b](https://github.com/zivavu/OpenMosh/commit/1f3546b735dbac93285ea511ecf73a705a073423))
* Switch projects from the editor's side drawer ([a9127e8](https://github.com/zivavu/OpenMosh/commit/a9127e81ff46cfdb1de5f82bff513f590868d8e6))


### Fixed

* Ask what happened before sending a crash report ([2e4fe63](https://github.com/zivavu/OpenMosh/commit/2e4fe63f2cab5354b4fdb93a47e629336f1d073c))
* Delete only the edit picked in the recent list ([3a28a07](https://github.com/zivavu/OpenMosh/commit/3a28a0752798e0e7116529831c5238d5bc988702))
* Fit the editor's top bar on every screen size ([6c87eee](https://github.com/zivavu/OpenMosh/commit/6c87eee7ca0dc356874a53ed0c5cc51c7659fc9c))
* Give the project menu a solid background ([200b807](https://github.com/zivavu/OpenMosh/commit/200b807415fadbf520d727729bb34b48cae7fe91))
* Keep a crash report's text when the dialog closes ([6ebf5b9](https://github.com/zivavu/OpenMosh/commit/6ebf5b9b773a447d616949aa4471ccccd9d7e045))
* Keep a project's timeline however many other files get opened ([2d6ad2a](https://github.com/zivavu/OpenMosh/commit/2d6ad2a0115d8a92227ecd67c84fd088e41d1f22))
* Keep a song's file type in project files ([a42ea34](https://github.com/zivavu/OpenMosh/commit/a42ea34d2d8e71bb55dec207aa21b02439c1f88e))
* Keep an old project's song when it's saved to a file ([7e907f2](https://github.com/zivavu/OpenMosh/commit/7e907f2f74fbec197fe2bf303c5ef69ebb018b8d))
* Keep every saved project and edit, however many there are ([c0aa8aa](https://github.com/zivavu/OpenMosh/commit/c0aa8aa22292a0efbdf09f57a47e70c35c010a80))
* Keep saving on older Safari ([d16b8d6](https://github.com/zivavu/OpenMosh/commit/d16b8d650d5735db605583d43a8147472a4e2fa2))
* Keep the effect chain in a crash report ([552b9e8](https://github.com/zivavu/OpenMosh/commit/552b9e85275a70d3e3cbdd9b08a6a3e510314607))
* Make Cancel stop an export when the encoder hangs ([1e2d9b1](https://github.com/zivavu/OpenMosh/commit/1e2d9b1568adc097837a96b4c2632f3e2721c374))
* Make Load a file the main button on the upload screen ([8447094](https://github.com/zivavu/OpenMosh/commit/8447094261165e0d5cbfe1c9237656e4adaf77b0))
* Offer a project download only where there's one project ([16080af](https://github.com/zivavu/OpenMosh/commit/16080af007962e0fb3db5b4804f440ebf994e27e))
* Open damaged projects instead of failing halfway ([bd95829](https://github.com/zivavu/OpenMosh/commit/bd958294c4c6e61b1bfda15de0c195f581f071b2))
* Open the project drawer on the Projects tab every time ([ec66711](https://github.com/zivavu/OpenMosh/commit/ec66711d1fda64d5e470aeec12d1d9934cc39d05))
* Release media files once they've been read ([6e6b765](https://github.com/zivavu/OpenMosh/commit/6e6b765fbccf10cea1e796ee34723132b9814fd2))
* Save media added just before a project file ([31223aa](https://github.com/zivavu/OpenMosh/commit/31223aa6d0e255896d48ea63806132c5d735946c))
* Save the slideshow's last change on reload or Back ([fee2a6b](https://github.com/zivavu/OpenMosh/commit/fee2a6b51320f78b3ab9b0894a63dd278e77bf2c))
* Say so when a panel fails to load, and let it retry ([e72cb3f](https://github.com/zivavu/OpenMosh/commit/e72cb3fc70b7d05634e95920990ec50d695584e2))
* Show 3D models that have no animation ([75568c3](https://github.com/zivavu/OpenMosh/commit/75568c355480d6c8098ee1bfd92557be50949241))
* Show a failed save even when an earlier one succeeded ([104e0c7](https://github.com/zivavu/OpenMosh/commit/104e0c71cd6a04817a3b8f5e4d383484151863ff))
* Stop filling browser storage with per-file settings ([999925d](https://github.com/zivavu/OpenMosh/commit/999925d1485d885a36155a93fad576c932a40114))
* Stop project files from fetching fonts from any site ([3c58d24](https://github.com/zivavu/OpenMosh/commit/3c58d2444b9a1f8de9ac7d59003a788f542d055b))
* Stop repeating the error message in Chrome crash reports ([299ed7f](https://github.com/zivavu/OpenMosh/commit/299ed7f871637031c80ac94a9a03ecbfe9777643))
* Take a video edit's text with it when it's deleted ([1f03852](https://github.com/zivavu/OpenMosh/commit/1f03852d09b0f6cd9f433264930a5c09fc953b82))
* Turn the camera off if the editor closes while it reopens ([ccc7093](https://github.com/zivavu/OpenMosh/commit/ccc70939213f6026f055be88bf55ef2d09b4d245))
* Undo a layer move or a BPM change in one step ([0325bc5](https://github.com/zivavu/OpenMosh/commit/0325bc515175734d9555c039a75a064fe197294e))


### Faster

* Clean up storage at most once a minute ([3e7f936](https://github.com/zivavu/OpenMosh/commit/3e7f936e36e7a9e71d93875ad1a0aec69684654f))
* Stop keeping every decoded song in memory ([e40725c](https://github.com/zivavu/OpenMosh/commit/e40725cc12346c7491059f3970eeca01511bbab2))
* Use less memory for undo history ([a13ce98](https://github.com/zivavu/OpenMosh/commit/a13ce981fe73b5ccadf95971cbb7d6e68a5d399a))
* Write exports to disk as they render, not to memory ([4e3ffd9](https://github.com/zivavu/OpenMosh/commit/4e3ffd924d993cb943505654f8d31271cee34767))

## [0.9.6](https://github.com/zivavu/OpenMosh/compare/v0.9.5...v0.9.6) (2026-09-30)


### Added

* Change a model's animation speed ([da085ce](https://github.com/zivavu/OpenMosh/commit/da085ce7dda0c7800eaad9d7247d34b6676f1885))
* Download saved projects from the upload screen ([bc7284b](https://github.com/zivavu/OpenMosh/commit/bc7284bbccc6cf4deb293cfbdbf075c0c7ad0466))
* Fit a 3D model's layer box to the model ([4bebb4b](https://github.com/zivavu/OpenMosh/commit/4bebb4bb43480d30b7942eff08053b5cd7dc3e22))
* Give Edges thickness, passthru and a line colour ([1b839ac](https://github.com/zivavu/OpenMosh/commit/1b839acb2981529f9fa00d3071dbc33f2f9c77e2))
* Keep working offline after the first visit ([f33a9d0](https://github.com/zivavu/OpenMosh/commit/f33a9d081853340034fd56ed0658d32191a81b5c))
* List live effects first in the effects panel ([9fdf203](https://github.com/zivavu/OpenMosh/commit/9fdf203a3856013fc44ae4c481f901f60445bf18))
* Make Halftone a crisp colour dot screen ([2a698fe](https://github.com/zivavu/OpenMosh/commit/2a698fe826bf6c7193e1ec9d08573afcfd4922c4))
* Open the matching issue form from the feedback dialog ([a6d4b34](https://github.com/zivavu/OpenMosh/commit/a6d4b343aaef43a8541068d781bb1997b4d368c3))
* Pick where a model's animation starts ([e952bcb](https://github.com/zivavu/OpenMosh/commit/e952bcb7f58d67b3b5b5aec53a62ff170b7aedd5))
* Play animated GLB and FBX models ([7bf75ac](https://github.com/zivavu/OpenMosh/commit/7bf75acb083bf29a34d876b09ac47427623e015b))
* Remove media straight from its preview ([519b37d](https://github.com/zivavu/OpenMosh/commit/519b37de80029a2efd2d5e26ac3aafa526c79d25))
* Save and open Editor projects as files ([a3bc491](https://github.com/zivavu/OpenMosh/commit/a3bc4919e9b09c455701d82887d8d56aefb7e147))
* Share presets as files ([9c9028e](https://github.com/zivavu/OpenMosh/commit/9c9028e6ce8e47b81cff659a8f5cfcefaaf642d5))
* Show a lighter 2D demo on slower devices ([aa46b12](https://github.com/zivavu/OpenMosh/commit/aa46b126691f1ea34fe9bbb1c43086953692fecd))
* Show a preview when an OpenMosh link is shared ([7d57578](https://github.com/zivavu/OpenMosh/commit/7d57578e9efea8f53d53ebd8756fabfcd204b61d))
* Try the app on a sample image with one click ([fd41703](https://github.com/zivavu/OpenMosh/commit/fd41703d0b209af015080f23fed72808550e1465))
* Warn up front when a browser can't export ([eedafd8](https://github.com/zivavu/OpenMosh/commit/eedafd824a63248d4a938bebb3b3e98bfeccc829))


### Fixed

* Change 3D Transform's spin speed without a jump ([4696fa8](https://github.com/zivavu/OpenMosh/commit/4696fa801c0c1bcdbc2e1025bbe908a95b188567))
* Detect a song's exact BPM so cuts stay on the beat ([fbe9953](https://github.com/zivavu/OpenMosh/commit/fbe9953c63c7c826f01cbf6437bcdc3a60bf3ce7))
* Hide the edit button when previewing a 3D model ([b696c31](https://github.com/zivavu/OpenMosh/commit/b696c3164013e17c9655415fa42135eec885fca3))
* Keep a mosh's live effects at the top of the list ([078344f](https://github.com/zivavu/OpenMosh/commit/078344f20751c0c0c6a4343bf1fd71f5a15f693b))
* Let random moshes and locks reach every effect ([4fdd807](https://github.com/zivavu/OpenMosh/commit/4fdd80717039c58f6293e66af67eea33810443ec))
* Make RGB Burst fire bursts instead of shaking the frame ([274ac65](https://github.com/zivavu/OpenMosh/commit/274ac6518a7cb5930c221170a0a2803555bc27eb))
* Split sped-up or trimmed videos where they were ([57445cb](https://github.com/zivavu/OpenMosh/commit/57445cbb7a6400634245611aad57fd28439b0bf5))
* Stop the upload screen clipping on short viewports ([038b2b4](https://github.com/zivavu/OpenMosh/commit/038b2b4be4ae6c4ae020630d13e439e938596394))

## [0.9.5](https://github.com/zivavu/OpenMosh/compare/v0.9.4...v0.9.5) (2026-09-29)


### Added

* Add Insta Color, 29 photo-app colour grades ([6a0490a](https://github.com/zivavu/OpenMosh/commit/6a0490aa0343b323691956884f78bfce7d4ad8f8))
* Always loop slideshow images ([63a44f2](https://github.com/zivavu/OpenMosh/commit/63a44f2e2a2ed070e34bb3e757b1d3265aa0e767))
* Give every moshed 3D model a 3D Transform ([f74c135](https://github.com/zivavu/OpenMosh/commit/f74c13578389a209fb153d51a00fd198efc9a996))
* Load OBJ and STL 3D models in the editor ([f593f34](https://github.com/zivavu/OpenMosh/commit/f593f347a87824edefdddae747c607a6789b5ea0))
* Remove the slideshow's per-image preset mode ([8ab6b10](https://github.com/zivavu/OpenMosh/commit/8ab6b108cdd46a599f8be8000ea2f99879ad2bc3))
* Show eight moshed 3D worlds behind the upload screen ([8208cbd](https://github.com/zivavu/OpenMosh/commit/8208cbdeed39466583a6b35d8d145a737d89bf70))
* Start slideshows with a beat line already drawn ([177f50c](https://github.com/zivavu/OpenMosh/commit/177f50cce2ebea7816983e6772a52c4a95116e3f))
* Turn 3D models in depth with the 3D Transform effect ([5f07af2](https://github.com/zivavu/OpenMosh/commit/5f07af2d98aba50c57b1cd213d82132bfa2c7964))


### Fixed

* Stop the slideshow preview sticking on one image ([94821b5](https://github.com/zivavu/OpenMosh/commit/94821b554b4f884aa9930793c8ae8fa9c6991989))

## [0.9.4](https://github.com/zivavu/OpenMosh/compare/v0.9.3...v0.9.4) (2026-09-28)


### Added

* Drag the repeated stretch to move or resize it ([074864b](https://github.com/zivavu/OpenMosh/commit/074864b6b42f61045181bd5cd51042f18f836c36))
* Drop media onto every selected clip at once ([74fc061](https://github.com/zivavu/OpenMosh/commit/74fc0611e0175a3cdd2e5eb59c4b823d641e4c24))
* Edit the effects of several selected clips at once ([6db54c5](https://github.com/zivavu/OpenMosh/commit/6db54c5d5285517cfff786ef7b0dc53883a594e7))
* Give the key's sliders more room at the low end ([5129dae](https://github.com/zivavu/OpenMosh/commit/5129dae4478b67c42acfd95f781a666581e54780))
* Hide the layer highlight after the first mosh ([37172a7](https://github.com/zivavu/OpenMosh/commit/37172a7d13b1d8d2bae4e3dd684a24a08dfc55d9))
* Key several colours, frame-wide or only where they touch ([a5c4c1a](https://github.com/zivavu/OpenMosh/commit/a5c4c1a2e5a83db9fb6d35111fb9f1621c2fbe73))
* Let Tile overlap its copies into mirrored patterns ([a4a73c8](https://github.com/zivavu/OpenMosh/commit/a4a73c8350390c7581337254e73d78d427118f20))
* Loop short videos to 20 seconds when dropped on a lane ([0329db6](https://github.com/zivavu/OpenMosh/commit/0329db68fdb356376186201133c1629d23675f28))
* Make Curated the default mosh style ([1686667](https://github.com/zivavu/OpenMosh/commit/168666760f2b76f97a1c20579b9b5d82ff69a934))
* Make Smear sharp, with Trail as optional ghosting ([5064465](https://github.com/zivavu/OpenMosh/commit/506446567457928faf3171769f51f251834be093))
* Preview Ctrl+click clips and size them like drops ([5855b46](https://github.com/zivavu/OpenMosh/commit/5855b4630d110717dbeff49384b94bdd0602aea4))
* Rebuild Vignette with feather, roundness and color ([e20ac63](https://github.com/zivavu/OpenMosh/commit/e20ac6323036e26a97a26db0654be174419c11b9))
* Remove the Under effects switch from layers ([9811365](https://github.com/zivavu/OpenMosh/commit/981136540ca68cb8a09a6d888aeecfd02f8b6afb))
* Rotate media layers from a handle on the canvas ([27fb509](https://github.com/zivavu/OpenMosh/commit/27fb509966a56d51668a3d9a1f7e7db39dcc9f77))
* Show loading cards in the media grid while files load ([2233c65](https://github.com/zivavu/OpenMosh/commit/2233c65070b502f7c4c7a8aa4162063f8f89935f))
* Show that Alt turns snapping off while dragging ([0619972](https://github.com/zivavu/OpenMosh/commit/0619972568d7da233550342c27a327a32e11dc96))
* Show when the Mosh settings are the editor's own ([5715479](https://github.com/zivavu/OpenMosh/commit/57154791313ce442b571b485d644fee73e9c47d5))


### Fixed

* Keep an edit made just before a reload ([d959994](https://github.com/zivavu/OpenMosh/commit/d959994ef81e4c7d05daa00684ac91bbe325c033))
* Keep Tracking boxes on their targets ([2ac1178](https://github.com/zivavu/OpenMosh/commit/2ac1178b1cdcdc47e2a768cff521ae03669b2772))
* Move audio-linked sliders in the clip effects panel again ([ec216b1](https://github.com/zivavu/OpenMosh/commit/ec216b1c9f2b6fbccd5d6c2565b45670bb09b232))
* Show the media editor's key exactly as it renders ([ffc63af](https://github.com/zivavu/OpenMosh/commit/ffc63afd6998011bb335eb7735be9c05e192ef85))
* Stop RGB slip and shatter jumping at their ends ([1a8bdbb](https://github.com/zivavu/OpenMosh/commit/1a8bdbb2cae656df89b8a460b3df3cc807f647d4))

## [0.9.3](https://github.com/zivavu/OpenMosh/compare/v0.9.2...v0.9.3) (2026-09-25)


### Added

* A Curated mosh style that picks effects that work together ([2d69748](https://github.com/zivavu/OpenMosh/commit/2d697487ad87a5f06cfd4a405af8f7749de70ef4))
* Click around the preview to deselect layers ([062952c](https://github.com/zivavu/OpenMosh/commit/062952c6dfba0f6554830d6bb167814e8b24225a))
* The selected layer is highlighted in the preview ([#9](https://github.com/zivavu/OpenMosh/issues/9)) ([6b08e8d](https://github.com/zivavu/OpenMosh/commit/6b08e8ded042c2a713d423734b7bfec6467f3f2f))
* Petri, Circle Warp, Polar and 3D Transform stay out of moshes ([4ebdfbd](https://github.com/zivavu/OpenMosh/commit/4ebdfbd3236fe70e9f1369cf5340cfb7ca6ec57e))
* Pixelate and Halftone stay out of moshes ([b541752](https://github.com/zivavu/OpenMosh/commit/b54175208bba87c9a9e471400a2738c8d5704568))
* Dropping an image on a lane lays down a 20-second clip ([d8ee62c](https://github.com/zivavu/OpenMosh/commit/d8ee62ce1a2d7da23806f7fe3fecb5912bb7abd2))
* Generated Voronoi and Stripes images are smoother and richer ([6eb0fc5](https://github.com/zivavu/OpenMosh/commit/6eb0fc535074c50c239379834035394604c12761))
* The timeline scrolls when you drag a clip past its edge ([#10](https://github.com/zivavu/OpenMosh/issues/10)) ([92a1565](https://github.com/zivavu/OpenMosh/commit/92a1565b95854da3b58e93f977e1e326ee449a2c))
* The upload screen shows the app version, linked to its release notes ([#6](https://github.com/zivavu/OpenMosh/issues/6)) ([c5c5a68](https://github.com/zivavu/OpenMosh/commit/c5c5a6859b8df40a2c5154ef1f79ccd804e242da))


### Fixed

* The selected layer stays selected when you drag over others ([#8](https://github.com/zivavu/OpenMosh/issues/8)) ([43493cd](https://github.com/zivavu/OpenMosh/commit/43493cd87d3323ab40c0b0f9cc184626d556fa78))

## [0.9.2](https://github.com/zivavu/OpenMosh/compare/v0.9.1...v0.9.2) (2026-09-24)


### Added

* Audio lanes in the editor, each with its own volume and mute
* Autosave status in the top bar
* Clip edges snap to where their media runs out
* Copy and paste audio clips, and add empty audio lanes
* Drag clips past the end to make the project longer
* Lock effects so moshing leaves them alone
* Loop audio clips, and see a mark wherever a clip starts over
* New lyrics lanes go on top
* Older editor projects are converted to audio lanes when you open them
* Pick which track the BPM is measured from
* Place text per clip and drag it around on the canvas
* Preview fonts on hover, step through them faster and select them all at once
* Projects have their own length, and shortening it trims clips that cross the new end
* Reopen the last project on reload
* Repeat any clip in the preview with R or the Repeat button
* Shift-drag to select joins, then move or copy them together
* Song projects are listed under their song
* Switch fonts on the beat
* Transitions between media clips, set from the join between two clips
* Video clips keep their sound with them until you detach it
* Volume control on every media clip


### Fixed

* Correct descriptions in the shortcuts list
* The audio clip bar works when nothing is selected
* The playhead stays put when the mix changes
* The selected FX clip isn't forced into the preview anymore
* The volume bar stays steady while you drag it

package com.openmosh.engine

import kotlinx.serialization.json.JsonPrimitive

/** Built-in presets that populate the Presets feed offline until a community feed is connected. */
object StarterPresets {
	val ALL: List<Preset> = listOf(
		preset(
			id = "starter-molten",
			name = "Molten",
			author = "@openmosh",
			fx("chrome", "amount" to 0.95, "metal" to "silver", "relief" to 0.55, "bands" to 1.8, "ripple" to 0.3, "speed" to 0.6),
			fx("prism-flare", "amount" to 0.45, "length" to 260.0, "cutoff" to 0.7, "angle" to 24.0, "rays" to 0.3),
		),
		preset(
			id = "starter-golden-repair",
			name = "Golden Repair",
			author = "@openmosh",
			fx("kintsugi", "amount" to 1.0, "metal" to "gold", "size" to 210.0, "width" to 5.0, "hairlines" to 0.45, "glaze" to 0.6, "seed" to 4.0, "speed" to 0.6),
			fx("vignette", "amount" to 0.4, "feather" to 0.85),
		),
		preset(
			id = "starter-cut-and-paste",
			name = "Cut and Paste",
			author = "@openmosh",
			fx("patchwork", "amount" to 0.7, "palette" to "riot", "cuts" to 5.0, "gap" to 0.0, "seed" to 7.0, "sync" to "free", "speed" to 0.5, "division" to "1"),
			fx("grain", "amount" to 0.18, "rgb" to 0.0, "blendMode" to "softlight"),
		),
		preset(
			id = "starter-wet-paint",
			name = "Wet Paint",
			author = "@openmosh",
			fx("brushwork", "amount" to 1.0, "length" to 30.0, "bristle" to 0.6, "vivid" to 0.55, "hue" to 0.35, "speed" to 0.5),
		),
		preset(
			id = "starter-legal-tender",
			name = "Legal Tender",
			author = "@openmosh",
			fx("engraving", "amount" to 1.0, "ink" to "banknote", "spacing" to 7.0, "wrap" to 0.55, "angle" to 28.0, "hatch" to 0.6),
		),
		preset(
			id = "starter-aura-photo",
			name = "Aura Photo",
			author = "@openmosh",
			fx("aura", "amount" to 0.9, "palette" to "acid", "detail" to 0.65, "cycle" to 1.0, "drift" to 0.4, "grain" to 0.45, "speed" to 0.5),
		),
		preset(
			id = "starter-rare-pull",
			name = "Rare Pull",
			author = "@openmosh",
			fx("holo-foil", "amount" to 0.85, "foil" to "shards", "size" to 64.0, "sparkle" to 0.5, "pastel" to 0.35, "speed" to 0.6),
			fx("vignette", "amount" to 0.35, "feather" to 0.9),
		),
		preset(
			id = "starter-dead-frequency",
			name = "Dead Frequency",
			author = "@openmosh",
			fx("ridgelines", "amount" to 1.0, "ink" to "white", "spacing" to 9.0, "height" to 0.55, "width" to 1.4, "fill" to 0.15, "signal" to 0.3, "speed" to 0.8),
			fx("channel-split", "mode" to "linear", "amount" to 3.0, "angle" to 0.0, "falloff" to 0.5, "speed" to 1.0, "saturation" to 0.5),
		),
		preset(
			id = "starter-pocket-camera",
			name = "Pocket Camera",
			author = "@openmosh",
			fx("dither", "amount" to 1.0, "palette" to "handheld", "pattern" to "bayer", "size" to 3.5, "contrast" to 0.5, "corrupt" to 0.2, "speed" to 2.0),
		),
		preset(
			id = "starter-dusk-lines",
			name = "Dusk Lines",
			author = "@openmosh",
			fx("moire", "amount" to 1.0, "colors" to "dusk", "spacing" to 9.0, "bend" to 0.55, "spread" to 20.0, "angle" to 20.0, "speed" to 0.4),
		),
		preset(
			id = "starter-vhs-dropout",
			name = "VHS Dropout",
			author = "@openmosh",
			fx("vhs", "static" to 0.35, "speed" to 1.0, "tracking" to 0.55),
			fx("channel-split", "mode" to "linear", "amount" to 6.0, "angle" to 0.0, "falloff" to 0.5, "speed" to 1.0, "saturation" to 0.5),
			fx("scanlines", "count" to 240.0, "amount" to 0.35),
			fx("grain", "amount" to 0.25, "rgb" to 1.0, "blendMode" to "additive"),
		),
		preset(
			id = "starter-datamosh",
			name = "Datamosh",
			author = "@openmosh",
			fx("data-bend", "intensity" to 45.0, "corruption" to 0.45, "channelShift" to 0.35, "speed" to 6.0),
			fx("slices", "count" to 14.0, "offset" to 28.0, "angle" to 0.0),
			fx("smear", "amount" to 0.35, "angle" to 0.0),
		),
		preset(
			id = "starter-pixel-sort",
			name = "Pixel Sort",
			author = "@openmosh",
			fx("pixel-sort", "threshold" to 0.35, "ceiling" to 0.9, "range" to 120.0, "direction" to "horizontal", "reverse" to 0.0),
			fx("color-correction", "brightness" to 0.0, "contrast" to 0.2, "hue" to 0.0, "saturation" to 0.25),
		),
		preset(
			id = "starter-thermal-scan",
			name = "Thermal Scan",
			author = "@openmosh",
			fx("thermal", "intensity" to 0.9, "palette" to "thermal"),
			fx("posterize", "levels" to 6.0),
			fx("scanlines", "count" to 180.0, "amount" to 0.3),
		),
		preset(
			id = "starter-halftone-print",
			name = "Halftone Print",
			author = "@openmosh",
			fx("halftone", "scale" to 7.0, "angle" to 0.0, "sharpness" to 12.0, "color" to 1.0),
			fx("bleach", "amount" to 0.35),
			fx("vignette", "amount" to 0.6, "feather" to 0.8),
		),
		preset(
			id = "starter-crt-composite",
			name = "Late Night CRT",
			author = "@tapehead",
			fx("composite", "bleed" to 14.0, "crawl" to 0.55, "crush" to 0.22, "mix" to 0.9),
			fx("scanlines", "count" to 280.0, "amount" to 0.38),
			fx("vignette", "amount" to 0.55, "feather" to 0.75, "roundness" to 0.85),
		),
		preset(
			id = "starter-neon-blueprint",
			name = "Neon Blueprint",
			author = "@vectra",
			fx("sobel-neon", "width" to 1.4, "neon" to 0.9, "brightness" to 1.2, "bgFade" to 0.35, "bgColor" to "#080c1a"),
			fx("duotone", "shadowColor" to "#10062e", "highlightColor" to "#6ee7c0", "intensity" to 0.55),
			fx("channel-split", "mode" to "radial", "amount" to 5.5, "falloff" to 0.65, "speed" to 0.4, "saturation" to 0.7),
		),
		preset(
			id = "starter-acid-duotone",
			name = "Acid Duotone",
			author = "@mira",
			fx("solarize", "pivot" to 0.48, "curve" to 2.2, "colorize" to 0.25),
			fx("trio-tone", "darkColor" to "#120428", "midColor" to "#c6a2ea", "brightColor" to "#6ee7c0", "intensity" to 0.85),
			fx("grain", "amount" to 0.22, "rgb" to 0.0, "blendMode" to "softlight"),
		),
		preset(
			id = "starter-stereo-drift",
			name = "Stereo Drift",
			author = "@anaglyph",
			fx("stereoscopic", "depth" to 18.0, "angle" to 12.0, "mode" to "anaglyph", "depthSource" to "edges", "focus" to 0.45),
			fx("wobble", "amount" to 14.0, "frequency" to 2.6, "speed" to 0.8),
			fx("insta-color", "filter" to "cyberpunk", "amount" to 0.45),
		),
		preset(
			id = "starter-ring-echo",
			name = "Ring Echo",
			author = "@kinetik",
			fx("ring-warp", "rings" to 5.5, "offset" to 0.15, "sync" to "beat", "division" to "0.5", "speed" to 0.35, "mode" to "double", "xSmear" to 0.2, "ySmear" to 0.2),
			fx("rgb-burst", "amplitude" to 4.5, "decay" to 0.4, "sync" to "beat", "division" to "1", "speed" to 1.1),
			fx("vignette", "amount" to 0.45, "feather" to 0.9),
		),
		preset(
			id = "starter-fiber-silk",
			name = "Fiber Silk",
			author = "@looma",
			fx("fiber-displace", "strength" to 0.48, "density" to 38.0, "comb" to 0.6, "angle" to 25.0, "chrome" to 0.5, "smoothness" to 0.35),
			fx("insta-color", "filter" to "vaporwave", "amount" to 0.55),
			fx("radial-blur", "strength" to 0.22),
		),
		preset(
			id = "starter-signal-pulse",
			name = "Signal Pulse",
			author = "@staticclub",
			fx("optical-flow", "amount" to 0.55, "speed" to 0.7),
			fx("soft-glitch", "amount" to 16.0, "speed" to 1.8),
			fx("insta-color", "filter" to "infrared", "amount" to 0.5),
			fx("grain", "amount" to 0.2, "rgb" to 1.0, "blendMode" to "additive"),
		),
	)

	private fun preset(id: String, name: String, author: String, vararg effects: PresetEffect) =
		Preset(id = id, name = name, author = author, effects = effects.toList())

	private fun fx(defId: String, vararg values: Pair<String, Any>) = PresetEffect(
		defId = defId,
		values = values.associate { (k, v) ->
			k to when (v) {
				is Number -> JsonPrimitive(v.toDouble())
				else -> JsonPrimitive(v.toString())
			}
		},
	)
}

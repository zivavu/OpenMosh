package com.openmosh.engine

import com.openmosh.engine.gl.ChainLink
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.doubleOrNull

/** One effect entry inside a [Preset]; mirrors the web app's preset shape. */
@Serializable
data class PresetEffect(
	val defId: String,
	val values: Map<String, JsonPrimitive> = emptyMap(),
	val enabled: Boolean = true,
)

/** A named effect chain that can be stored locally, shared, or loaded into the Presets feed. */
@Serializable
data class Preset(
	val id: String,
	val name: String,
	/** Whose preset this is a copy of; null on the user's own. */
	val author: String? = null,
	val effects: List<PresetEffect>,
	/** On the user's own preset: everyone can see it. */
	val isPublic: Boolean = false,
) {
	/** Resolves every effect in [pack] this app can run, disabled ones hidden, clamping values and filling defaults. */
	fun toChain(pack: EffectPack): List<ChainLink> = effects.mapNotNull { entry ->
		val effect = pack.effect(entry.defId) ?: return@mapNotNull null
		if (!effect.isSupported) return@mapNotNull null
		val resolved = effect.params.associate { param ->
			val raw = entry.values[param.key]
			param.key to coerceParam(param, raw)
		}
		ChainLink(effect, resolved, hidden = !entry.enabled)
	}

	/** Whether this phone can show the preset as its author made it, without choking on it. */
	fun runsWhole(pack: EffectPack): Boolean =
		effects.size in 1..MAX_SHARED_EFFECTS && effects.all { pack.effect(it.defId)?.isSupported == true }

	/** This preset called [to], or unchanged where that says nothing. */
	fun renamed(to: String): Preset = to.trim().take(NAME_LENGTH).let { if (it.isEmpty()) this else copy(name = it) }

	companion object {
		const val NAME_LENGTH = 40
		const val MAX_SHARED_EFFECTS = 24

		fun fromChain(
			id: String,
			name: String,
			links: List<ChainLink>,
			author: String? = null,
		): Preset = Preset(
			id = id,
			name = name,
			author = author,
			effects = links.map { link ->
				PresetEffect(
					defId = link.effect.id,
					values = link.effect.params.associate { param ->
						val value = link.values[param.key] ?: param.defaultValue
						param.key to toPrimitive(value)
					},
					enabled = !link.hidden,
				)
			},
		)

		private fun coerceParam(param: Param, raw: JsonPrimitive?): Any {
			if (raw == null) return param.defaultValue
			return when (param) {
				is Param.Range -> {
					val n = raw.doubleOrNull?.takeIf { it.isFinite() } ?: return param.default
					n.coerceIn(param.min, param.max)
				}
				is Param.Select -> {
					val s = raw.content
					if (param.options.any { it.value == s }) s else param.default
				}
				is Param.Checkbox -> {
					val n = raw.doubleOrNull
					when {
						n != null -> if (n >= 0.5) 1.0 else 0.0
						raw.content.equals("true", ignoreCase = true) -> 1.0
						raw.content.equals("false", ignoreCase = true) -> 0.0
						else -> param.default
					}
				}
				is Param.Color -> {
					val s = raw.content
					if (s.startsWith("#") && (s.length == 4 || s.length == 7)) s else param.default
				}
			}
		}

		private fun toPrimitive(value: Any): JsonPrimitive = when (value) {
			is Number -> JsonPrimitive(value.toDouble())
			is Boolean -> JsonPrimitive(if (value) 1.0 else 0.0)
			else -> JsonPrimitive(value.toString())
		}
	}
}

object PresetJson {
	private val json = Json {
		ignoreUnknownKeys = true
		encodeDefaults = true
	}

	fun encode(preset: Preset): String = json.encodeToString(preset)

	fun decode(text: String): Preset = json.decodeFromString(text)

	fun encodeList(presets: List<Preset>): String = json.encodeToString(presets)

	fun decodeList(text: String): List<Preset> = json.decodeFromString(text)

	fun encodeEffects(effects: List<PresetEffect>): String = json.encodeToString(effects)

	fun decodeEffects(text: String): List<PresetEffect> = json.decodeFromString(text)
}

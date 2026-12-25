package com.openmosh.engine

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonClassDiscriminator

/** The effect catalog exported from the web app (`bun run export:android-fx`). */
@Serializable
data class EffectPack(
	val format: Int,
	val vertex: String,
	val effectFrameShortSide: Int,
	val stages: List<String>,
	val families: Map<String, FamilyRule>,
	val effects: List<Effect>,
) {
	fun effect(id: String): Effect? = effects.find { it.id == id }

	companion object {
		const val FORMAT = 1

		private val json = Json { ignoreUnknownKeys = true }

		fun parse(text: String): EffectPack {
			val pack = json.decodeFromString<EffectPack>(text)
			check(pack.format == FORMAT) {
				"effects.json is format ${pack.format}, this build reads $FORMAT"
			}
			return pack
		}
	}
}

@Serializable
data class FamilyRule(val weight: Double, val cap: Int, val hero: Boolean)

@Serializable
data class Curation(val stage: String, val family: String, val amount: Amount? = null) {
	@Serializable
	data class Amount(val key: String, val centered: Boolean = false)
}

@Serializable
data class Rate(val param: String, val exponent: Double, val restsAtZero: Boolean)

@Serializable
data class Pass(
	val fragment: String,
	val linearFilter: Boolean = false,
	val feedback: Boolean = false,
	val pyramid: Boolean = false,
	val conditional: Boolean = false,
	val hdrFeedback: Boolean = false,
	val opaqueOutput: Boolean = false,
)

@Serializable
data class Effect(
	val id: String,
	val name: String,
	val hint: String? = null,
	val animated: Boolean,
	val moshable: Boolean,
	val neverRolled: Boolean,
	val needsAudio: Boolean,
	val needsPlayback: Boolean,
	val rate: Rate? = null,
	val curation: Curation? = null,
	val params: List<Param>,
	val prePasses: List<Pass>,
	val main: Pass,
	val uniforms: List<Binding>?,
	val handPort: List<String>,
) {
	/** One pass, no history, every uniform bound as data: runnable without hand-ported code. */
	val isSinglePass: Boolean
		get() = prePasses.isEmpty() && !main.feedback && uniforms != null && !needsAudio

	/** Plain passes ahead of the main one, each drawn once with nothing carried between frames. */
	val isMultiPass: Boolean
		get() = prePasses.isNotEmpty() && prePasses.none { it.pyramid || it.feedback || it.conditional } &&
			!main.feedback && uniforms != null && !needsAudio && ISNOOP_RULE !in handPort

	/** Hand-ported single-pass audio spectrum visualizer. */
	val isAudioBars: Boolean
		get() = id == "audio-bars" && prePasses.isEmpty()

	/** Multi-pass Dual-Kawase bloom effect. */
	val isGlow: Boolean
		get() = id == "glow" && prePasses.size == 2 && prePasses[1].pyramid && uniforms != null

	/** Every effect the Android renderer can run. */
	val isSupported: Boolean
		get() = isSinglePass || isMultiPass || isAudioBars || isGlow

	fun defaults(): Map<String, Any> = params.associate { it.key to it.defaultValue }

	private companion object {
		/** Values at which the web skips the effect whole; its half-size passes would soften the picture. */
		const val ISNOOP_RULE = "isNoop rule"
	}
}

@Serializable
sealed interface Param {
	val key: String
	val label: String
	val conditional: Boolean
	val defaultValue: Any

	@Serializable
	@SerialName("range")
	data class Range(
		override val key: String,
		override val label: String,
		val min: Double,
		val max: Double,
		val step: Double,
		val default: Double,
		val moshMin: Double? = null,
		val moshMax: Double? = null,
		val curve: Double? = null,
		override val conditional: Boolean = false,
	) : Param {
		override val defaultValue: Any get() = default
	}

	@Serializable
	@SerialName("select")
	data class Select(
		override val key: String,
		override val label: String,
		val default: String,
		val options: List<Option>,
		val moshOptions: List<String>? = null,
		override val conditional: Boolean = false,
	) : Param {
		override val defaultValue: Any get() = default
	}

	@Serializable
	@SerialName("checkbox")
	data class Checkbox(
		override val key: String,
		override val label: String,
		val default: Double,
		override val conditional: Boolean = false,
	) : Param {
		override val defaultValue: Any get() = default
	}

	@Serializable
	@SerialName("color")
	data class Color(
		override val key: String,
		override val label: String,
		val default: String,
		override val conditional: Boolean = false,
	) : Param {
		override val defaultValue: Any get() = default
	}

	@Serializable
	data class Option(val label: String, val value: String)
}

/** How one uniform follows one param; mirrors `index-fx/bindings.ts`. */
@OptIn(ExperimentalSerializationApi::class)
@Serializable
@JsonClassDiscriminator("kind")
sealed interface Binding {
	val uniform: String
	val param: String

	@Serializable
	@SerialName("float")
	data class Float(override val uniform: String, override val param: String) : Binding

	@Serializable
	@SerialName("int")
	data class Int(override val uniform: String, override val param: String) : Binding

	@Serializable
	@SerialName("choice")
	data class Choice(
		override val uniform: String,
		override val param: String,
		val glsl: String,
		val table: List<Double>,
	) : Binding

	@Serializable
	@SerialName("color")
	data class Color(override val uniform: String, override val param: String) : Binding
}

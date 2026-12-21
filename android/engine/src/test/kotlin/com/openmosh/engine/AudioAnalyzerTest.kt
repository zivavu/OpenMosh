package com.openmosh.engine

import kotlin.math.PI
import kotlin.math.sin
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AudioAnalyzerTest {
	private fun sinePcm(freqHz: Double, sampleRate: Int = 44100, frames: Int = 2048, amp: Double = 0.6): ShortArray =
		ShortArray(frames) { i ->
			(sin(2.0 * PI * freqHz * i / sampleRate) * amp * 32767.0).toInt().toShort()
		}

	@Test
	fun isolatesBassFromHighSineWaves() {
		val analyzer = AudioAnalyzer()
		val bass = sinePcm(80.0)
		repeat(4) { analyzer.pushPcm(bass, bass.size, 44100, channels = 1) }
		val lowSnap = analyzer.stepSnapshot(dt = 0.05, active = true)
		assertNotNull(lowSnap.bins)
		val bins = lowSnap.bins!!
		// 80 Hz sits around bin 2 at 44100 Hz / 1024 FFT; 6000 Hz sits around bin 139.
		val bassBin = (bins[2].toInt() and 0xff)
		val highBin = (bins[139].toInt() and 0xff)
		assertTrue("expected bass bin ($bassBin) >> high bin ($highBin)", bassBin > highBin + 80)

		analyzer.reset()
		val high = sinePcm(6000.0)
		repeat(4) { analyzer.pushPcm(high, high.size, 44100, channels = 1) }
		val highSnap = analyzer.stepSnapshot(dt = 0.05, active = true)
		val hBins = highSnap.bins!!
		val bassBin2 = (hBins[2].toInt() and 0xff)
		val highBin2 = (hBins[139].toInt() and 0xff)
		assertTrue("expected high bin ($highBin2) >> bass bin ($bassBin2)", highBin2 > bassBin2 + 80)
	}

	@Test
	fun tracksDynamicHitsAndDecaysOnSilence() {
		val analyzer = AudioAnalyzer()
		val quiet = sinePcm(100.0, amp = 0.02)
		repeat(5) {
			analyzer.pushPcm(quiet, quiet.size, 44100, channels = 1)
			analyzer.stepSnapshot(dt = 0.1, active = true)
		}
		val loud = sinePcm(100.0, amp = 0.85)
		repeat(3) { analyzer.pushPcm(loud, loud.size, 44100, channels = 1) }
		val hit = analyzer.stepSnapshot(dt = 0.03, active = true)
		assertTrue("bass hit should surge: ${hit.levels.bass}", hit.levels.bass > 0.6f)

		var decayed = hit
		repeat(30) { decayed = analyzer.stepSnapshot(dt = 0.05, active = false) }
		assertTrue("inactive analyzer should decay: ${decayed.levels.bass}", decayed.levels.bass < 0.05f)
	}

	@Test
	fun higherSmoothingSlowsReleaseAndEasesAttack() {
		fun runWithSmoothing(smoothing: Double): Pair<Float, Float> {
			val analyzer = AudioAnalyzer()
			val quiet = sinePcm(100.0, amp = 0.02)
			repeat(5) {
				analyzer.pushPcm(quiet, quiet.size, 44100, channels = 1)
				analyzer.stepSnapshot(dt = 0.1, active = true, smoothing = smoothing)
			}
			val loud = sinePcm(100.0, amp = 0.85)
			repeat(3) { analyzer.pushPcm(loud, loud.size, 44100, channels = 1) }
			val firstHit = analyzer.stepSnapshot(dt = 0.02, active = true, smoothing = smoothing).levels.bass
			// Let it settle near peak, then cut to silence and measure after 100 ms.
			repeat(40) {
				analyzer.pushPcm(loud, loud.size, 44100, channels = 1)
				analyzer.stepSnapshot(dt = 0.05, active = true, smoothing = smoothing)
			}
			var afterRelease = 0f
			repeat(5) {
				afterRelease = analyzer.stepSnapshot(dt = 0.02, active = false, smoothing = smoothing).levels.bass
			}
			return firstHit to afterRelease
		}

		val (snappyAttack, snappyRelease) = runWithSmoothing(0.05)
		val (smoothAttack, smoothRelease) = runWithSmoothing(0.95)
		assertTrue(
			"high smoothing should ease into a hit ($smoothAttack < $snappyAttack)",
			smoothAttack < snappyAttack - 0.1f,
		)
		assertTrue(
			"high smoothing should glide down slower ($smoothRelease > $snappyRelease)",
			smoothRelease > snappyRelease + 0.2f,
		)
	}

	@Test
	fun spectrumBarsRespondAndFallWithPeakHold() {
		val bars = SpectrumBars()
		val bins = ByteArray(512) { 210.toByte() }
		val rise = bars.step(bins, sampleRate = 44100, dt = 0.05, barCount = 16, smoothing = 0.2)
		assertEquals(32, rise.size)
		val midBar = 8
		val levelMid = rise[midBar * 2].toInt() and 0xff
		val peakMid = rise[midBar * 2 + 1].toInt() and 0xff
		assertTrue("level should rise ($levelMid)", levelMid > 50)
		assertTrue("peak should be >= level ($peakMid >= $levelMid)", peakMid >= levelMid)

		// After silence, bar falls while peak cap holds briefly above it.
		var after = rise
		repeat(5) {
			after = bars.step(null, sampleRate = 44100, dt = 0.05, barCount = 16, smoothing = 0.2)
		}
		val fallenLevel = after[midBar * 2].toInt() and 0xff
		val heldPeak = after[midBar * 2 + 1].toInt() and 0xff
		assertTrue("level should fall ($fallenLevel < $levelMid)", fallenLevel < levelMid)
		assertTrue("peak should hold above falling bar ($heldPeak > $fallenLevel)", heldPeak > fallenLevel)
	}

	@Test
	fun audioReactivityModulatesCuratedAmountWithinParamBounds() {
		val pack = EffectPack.parse(java.io.File("src/main/assets/effects.json").readText())
		val bulge = pack.effect("bulge")!!
		val base = bulge.defaults()
		val silent = AudioReactivity.modulateValues(bulge, base, AudioLevels.SILENT, AudioReactiveMode.AUTO, 0.8f)
		val loud = AudioReactivity.modulateValues(
			bulge,
			base,
			AudioLevels(bass = 1f, mid = 0.5f, high = 0.2f, all = 0.8f),
			AudioReactiveMode.AUTO,
			0.8f,
		)
		val p = bulge.params.first { it.key == bulge.curation!!.amount!!.key } as Param.Range
		val vSilent = silent[p.key] as Double
		val vLoud = loud[p.key] as Double
		assertTrue("loud ($vLoud) should exceed silent ($vSilent)", vLoud > vSilent)
		assertTrue(vSilent in p.min..p.max)
		assertTrue(vLoud in p.min..p.max)

		// Off mode returns untouched values.
		val off = AudioReactivity.modulateValues(bulge, base, AudioLevels(bass = 1f), AudioReactiveMode.OFF, 1f)
		assertEquals(base, off)
	}

	@Test
	fun audioReactivityCoversFallbackTargetsSpeedAndBeatMode() {
		val pack = EffectPack.parse(java.io.File("src/main/assets/effects.json").readText())

		// Fallback targets work for effects without a curated amount param.
		val halftone = pack.effect("halftone")!!
		assertTrue(AudioReactivity.isReactive(halftone))
		val htBase = halftone.defaults()
		val htLow = AudioReactivity.modulateValues(halftone, htBase, AudioLevels.SILENT, AudioReactiveMode.BASS, 0.8f)["scale"] as Double
		val htHigh = AudioReactivity.modulateValues(halftone, htBase, AudioLevels(bass = 1f), AudioReactiveMode.BASS, 0.8f)["scale"] as Double
		assertTrue("halftone scale should jump on bass ($htHigh > $htLow)", htHigh > htLow + 10.0)

		// Inverted target drops posterize levels on hits for punchier quantization.
		val posterize = pack.effect("posterize")!!
		assertTrue(AudioReactivity.isReactive(posterize))
		val pBase = posterize.defaults()
		val pLow = AudioReactivity.modulateValues(posterize, pBase, AudioLevels.SILENT, AudioReactiveMode.FULL, 0.8f)["levels"] as Double
		val pHigh = AudioReactivity.modulateValues(posterize, pBase, AudioLevels(all = 1f), AudioReactiveMode.FULL, 0.8f)["levels"] as Double
		assertTrue("posterize levels should drop on hits ($pHigh < $pLow)", pHigh < pLow - 5.0)

		// Animated effects surge their rate param on hits when not beat-synced.
		val wobble = pack.effect("wobble")!!
		val wBase = wobble.defaults()
		val wSilent = AudioReactivity.modulateValues(wobble, wBase, AudioLevels.SILENT, AudioReactiveMode.AUTO, 0.8f)
		val wHit = AudioReactivity.modulateValues(wobble, wBase, AudioLevels(bass = 1f), AudioReactiveMode.AUTO, 0.8f)
		val sSilent = wSilent["speed"] as Double
		val sHit = wHit["speed"] as Double
		assertTrue("wobble speed should surge on bass ($sHit > $sSilent)", sHit > sSilent * 2.0)

		// Beat mode peaks right on the downbeat and relaxes between beats.
		val onBeat = AudioReactivity.bandFor(
			wobble,
			AudioLevels(bass = 0.2f, all = 0.6f),
			AudioReactiveMode.BEAT,
			beat = BeatState(beatPhase = 4.01, beatsPerSecond = 2.0),
		)
		val offBeat = AudioReactivity.bandFor(
			wobble,
			AudioLevels(bass = 0.2f, all = 0.6f),
			AudioReactiveMode.BEAT,
			beat = BeatState(beatPhase = 4.75, beatsPerSecond = 2.0),
		)
		assertTrue("beat mode should peak on downbeat ($onBeat >> $offBeat)", onBeat > 0.8f && offBeat < 0.1f)

		// Beat mode falls back to bass when no BPM is active.
		val fallback = AudioReactivity.bandFor(
			wobble,
			AudioLevels(bass = 0.72f, all = 0.3f),
			AudioReactiveMode.BEAT,
			beat = null,
		)
		assertEquals(0.72f, fallback, 1e-5f)
	}

	@Test
	fun liveUnprofiledAudioMaintainsWideDynamicSwing() {
		val analyzer = AudioAnalyzer()
		val sampleRate = 44100
		val hop = sampleRate / 60
		var bassMin = 1f
		var bassMax = 0f
		var sampleIndex = 0
		repeat(60 * 5) { frame ->
			val chunk = ShortArray(hop) { i ->
				val t = (sampleIndex + i).toDouble() / sampleRate
				val beatPos = t % 0.5
				val hit = if (beatPos < 0.08) (1.0 - beatPos / 0.08) else 0.0
				// Modest mic room signal with constant floor + rhythmic kicks.
				val amp = 0.06 + 0.14 * hit
				(sin(2.0 * PI * 75.0 * t) * amp * 32767.0).toInt().toShort()
			}
			sampleIndex += hop
			analyzer.pushPcm(chunk, chunk.size, sampleRate, channels = 1)
			val snap = analyzer.stepSnapshot(dt = 1.0 / 60.0, active = true)
			if (frame >= 90) {
				bassMin = minOf(bassMin, snap.levels.bass)
				bassMax = maxOf(bassMax, snap.levels.bass)
			}
		}
		assertTrue("live mic bass should drop between hits ($bassMin)", bassMin < 0.35f)
		assertTrue("live mic bass should peak hard on hits ($bassMax)", bassMax > 0.75f)
	}

	@Test
	fun resolvesAudioBarsUniforms() {
		val pack = EffectPack.parse(java.io.File("src/main/assets/effects.json").readText())
		val audioBars = pack.effect("audio-bars")!!
		assertTrue(audioBars.isAudioBars)
		assertTrue(audioBars.isSupported)
		val resolved = Uniforms.resolve(audioBars, audioBars.defaults())
		assertEquals(Uniforms.uniformNames(audioBars), resolved.map { it.name })
		val punch = resolved.first { it.name == "u_punch" } as UniformValue.F1
		assertEquals(1.5f, punch.value, 1e-4f)
	}
}

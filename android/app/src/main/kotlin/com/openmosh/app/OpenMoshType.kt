package com.openmosh.app

import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

/** The web app's typefaces: Archivo for words, JetBrains Mono for numbers. */
object OpenMoshType {
	private val Archivo = FontFamily(
		listOf(FontWeight.Medium, FontWeight.SemiBold).map { archivo(it, width = 100f) },
	)
	private val ArchivoWide = FontFamily(
		archivo(FontWeight.Bold, width = 116f),
		archivo(FontWeight.ExtraBold, width = 125f),
	)
	private val Mono = FontFamily(
		Font(
			R.font.jetbrains_mono,
			FontWeight.SemiBold,
			variationSettings = FontVariation.Settings(FontVariation.weight(600)),
		),
	)

	val Label = TextStyle(fontFamily = Archivo, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
	val Heading = Label.copy(fontSize = 18.sp)
	val Tab = Label.copy(fontSize = 14.sp)
	val Caption = Label.copy(fontWeight = FontWeight.Medium, fontSize = 12.sp, lineHeight = 15.sp)
	val EffectName = TextStyle(fontFamily = ArchivoWide, fontWeight = FontWeight.Bold, fontSize = 16.sp)
	val Title = TextStyle(fontFamily = ArchivoWide, fontWeight = FontWeight.ExtraBold, fontSize = 28.sp, lineHeight = 32.sp)
	val Value = TextStyle(fontFamily = Mono, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
	val BigValue = TextStyle(fontFamily = ArchivoWide, fontWeight = FontWeight.ExtraBold)

	private fun archivo(weight: FontWeight, width: Float) = Font(
		R.font.archivo,
		weight,
		variationSettings = FontVariation.Settings(FontVariation.weight(weight.weight), FontVariation.width(width)),
	)
}

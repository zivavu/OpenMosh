package com.openmosh.app

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/** Palette matching the web app's dark signal-path theme (`src/app.css`). */
object OpenMoshColors {
	val Ink = Color(0xFF0A0A0C)
	val Surface = Color(0xFF101014)
	val Raised = Color(0xFF17171D)
	val Sunken = Color(0xFF08080A)

	/** A control on a [Surface], and the part of a slider that is on. */
	val Control = Color(0xFF1B1B22)
	val ControlFill = Color(0xFF363642)

	val Line = Color(0x14FFFFFF)
	val LineStrong = Color(0x2EFFFFFF)

	val TextPrimary = Color(0xFFECECF0)
	val TextSecondary = Color(0xFF9A9AA6)
	val TextMuted = Color(0xFF6E6E7A)

	val Live = Color(0xFF6EE7C0)
	val LiveDim = Color(0xFF2F6A5B)
	val Mosh = Color(0xFFC6A2EA)
	val MoshDim = Color(0xFF6A5080)
	val Rec = Color(0xFFFF5F56)

	val ScrimGlass = Color(0x8C0A0A0C)
	val PillGlass = Color(0x78101014)
}

private val Scheme = darkColorScheme(
	primary = OpenMoshColors.Live,
	onPrimary = OpenMoshColors.Ink,
	primaryContainer = OpenMoshColors.LiveDim,
	onPrimaryContainer = OpenMoshColors.TextPrimary,
	secondary = OpenMoshColors.Mosh,
	onSecondary = OpenMoshColors.Ink,
	secondaryContainer = OpenMoshColors.MoshDim,
	onSecondaryContainer = OpenMoshColors.TextPrimary,
	error = OpenMoshColors.Rec,
	onError = OpenMoshColors.Ink,
	background = OpenMoshColors.Ink,
	onBackground = OpenMoshColors.TextPrimary,
	surface = OpenMoshColors.Surface,
	onSurface = OpenMoshColors.TextPrimary,
	surfaceVariant = OpenMoshColors.Raised,
	onSurfaceVariant = OpenMoshColors.TextSecondary,
	outline = OpenMoshColors.LineStrong,
	outlineVariant = OpenMoshColors.Line,
)

@Composable
fun OpenMoshTheme(content: @Composable () -> Unit) {
	MaterialTheme(colorScheme = Scheme, content = content)
}

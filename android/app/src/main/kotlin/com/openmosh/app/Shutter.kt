package com.openmosh.app

import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

val ShutterSize = 74.dp

/** Its ring comes apart under the finger. While [recording] it turns into a stop button. */
@Composable
fun Shutter(
	mode: CaptureMode,
	enabled: Boolean,
	onClick: () -> Unit,
	modifier: Modifier = Modifier,
	recording: Boolean = false,
	progress: () -> Float = { 0f },
) {
	val touch = remember { MutableInteractionSource() }
	val pressed by touch.collectIsPressedAsState()
	val split by animateFloatAsState(if (pressed) 5f else 0f, label = "shutterSplit")
	val core by animateDpAsState(if (recording) 26.dp else 56.dp, label = "shutterCore")
	val corner by animateDpAsState(if (recording) 7.dp else 28.dp, label = "shutterCorner")
	val description = when {
		recording -> "Stop recording"
		mode == CaptureMode.VIDEO -> "Record a video"
		else -> "Take the picture"
	}
	Box(
		contentAlignment = Alignment.Center,
		modifier = modifier
			.size(ShutterSize)
			.alpha(if (enabled || recording) 1f else 0.45f)
			.drawBehind {
				val line = Stroke(3.5.dp.toPx())
				val radius = (size.minDimension - line.width) / 2
				val shift = Offset(split.dp.toPx(), 0f)
				if (split > 0f) {
					drawCircle(OpenMoshColors.Rec, radius, center - shift, style = line)
					drawCircle(OpenMoshColors.Live, radius, center + shift, style = line)
				}
				drawCircle(Color.White.copy(alpha = if (recording) 0.35f else 1f), radius, style = line)
				if (recording) {
					drawArc(
						color = OpenMoshColors.Rec,
						startAngle = -90f,
						sweepAngle = 360f * progress(),
						useCenter = false,
						topLeft = center - Offset(radius, radius),
						size = Size(radius * 2, radius * 2),
						style = Stroke(line.width, cap = StrokeCap.Round),
					)
				}
			}
			.clip(CircleShape)
			.clickable(touch, indication = null, enabled = enabled || recording, role = Role.Button, onClick = onClick)
			.semantics { contentDescription = description },
	) {
		Box(
			Modifier
				.size(core)
				.background(
					if (recording || mode == CaptureMode.VIDEO) OpenMoshColors.Rec else Color.White,
					RoundedCornerShape(corner),
				),
		)
	}
}

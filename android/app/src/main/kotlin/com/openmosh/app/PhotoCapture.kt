package com.openmosh.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.unit.dp
import com.openmosh.engine.PhotoFraming
import com.openmosh.engine.PhotoRatio

/** The camera as it is, for taking the photo to mosh. What [ratio] leaves out is shaded. */
@Composable
fun PhotoCapture(
	cameraReady: Boolean,
	busy: Boolean,
	flash: Boolean,
	cameraSize: Pair<Int, Int>?,
	ratio: PhotoRatio,
	onRatio: (PhotoRatio) -> Unit,
	onFlip: (() -> Unit)?,
	onShutter: () -> Unit,
	onCancel: () -> Unit,
) {
	Box(Modifier.fillMaxSize()) {
		if (cameraSize != null) LeftOut(cameraSize, ratio)
		Scrim(Alignment.TopCenter, 120, 0.6f)
		Scrim(Alignment.BottomCenter, 200, 0.8f)
		Row(
			Modifier
				.fillMaxWidth()
				.safeDrawingPadding()
				.padding(horizontal = 6.dp, vertical = 6.dp),
		) {
			BareIconButton(MoshIcons.Close, "Cancel", onCancel)
			Spacer(Modifier.weight(1f))
			if (onFlip != null) BareIconButton(MoshIcons.FlipCamera, "Flip camera", onFlip)
		}
		CameraStarting(!cameraReady, Modifier.align(Alignment.Center))
		Column(
			horizontalAlignment = Alignment.CenterHorizontally,
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.safeDrawingPadding()
				.padding(bottom = 10.dp),
		) {
			Shutter(mode = CaptureMode.PHOTO, enabled = cameraReady && !busy, onClick = onShutter)
			Row {
				for (choice in VIEWFINDER_RATIOS) {
					val label = if (choice == PhotoRatio.ORIGINAL) "Full" else choice.label
					ModeWord(label, choice == ratio) { onRatio(choice) }
				}
			}
		}
		ShutterFlash(flash)
	}
}

@Composable
private fun LeftOut(cameraSize: Pair<Int, Int>, ratio: PhotoRatio) =
	Canvas(Modifier.fillMaxSize()) {
		val (w, h) = cameraSize
		val scale = minOf(size.width / w, size.height / h)
		val left = (size.width - w * scale) / 2
		val top = (size.height - h * scale) / 2
		val cut = PhotoFraming(ratio).cut(w, h)
		clipRect(
			left + cut.left * scale,
			top + cut.top * scale,
			left + (cut.left + cut.width) * scale,
			top + (cut.top + cut.height) * scale,
			ClipOp.Difference,
		) {
			drawRect(Color.Black.copy(alpha = 0.72f))
		}
	}

/** The camera is already as tall as a story, so only shorter shapes are worth offering. */
private val VIEWFINDER_RATIOS =
	listOf(PhotoRatio.ORIGINAL, PhotoRatio.PORTRAIT_3_4, PhotoRatio.PORTRAIT_4_5, PhotoRatio.SQUARE)

@Composable
fun CameraStarting(visible: Boolean, modifier: Modifier) =
	AnimatedVisibility(visible, enter = fadeIn(), exit = fadeOut(), modifier = modifier) {
		StatusPill("Starting camera…") { Spinner(16) }
	}

@Composable
fun ShutterFlash(visible: Boolean) =
	AnimatedVisibility(visible, enter = fadeIn(), exit = fadeOut(), modifier = Modifier.fillMaxSize()) {
		Box(Modifier.fillMaxSize().background(Color.White.copy(alpha = 0.65f)))
	}

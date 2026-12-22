package com.openmosh.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp

/** The camera as it is, for taking the photo to mosh. */
@Composable
fun PhotoCapture(
	cameraReady: Boolean,
	busy: Boolean,
	flash: Boolean,
	onFlip: (() -> Unit)?,
	onShutter: () -> Unit,
	onCancel: () -> Unit,
) {
	Box(Modifier.fillMaxSize()) {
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
		Shutter(
			mode = CaptureMode.PHOTO,
			enabled = cameraReady && !busy,
			onClick = onShutter,
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.safeDrawingPadding()
				.padding(bottom = 54.dp),
		)
		ShutterFlash(flash)
	}
}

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

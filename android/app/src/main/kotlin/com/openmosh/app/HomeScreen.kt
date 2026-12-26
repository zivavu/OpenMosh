package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** Where a picture comes from. Null leaves a source out. */
class PictureSources(
	val onCamera: (() -> Unit)?,
	val onTakePhoto: (() -> Unit)?,
	val onGallery: () -> Unit,
	val onLastPhoto: (() -> Unit)? = null,
	val cameraOn: Boolean = false,
)

/** The way in. [homePicture] plays behind it, and a tap on it rolls the next look. */
@Composable
fun HomeScreen(sources: PictureSources, toast: String?, onAccount: () -> Unit, onRoll: () -> Unit) {
	val haptics = LocalHapticFeedback.current
	val latestRoll by rememberUpdatedState(onRoll)
	Box(Modifier.fillMaxSize()) {
		Box(
			Modifier
				.fillMaxSize()
				.pointerInput(Unit) {
					detectTapGestures {
						haptics.performHapticFeedback(HapticFeedbackType.SegmentTick)
						latestRoll()
					}
				}
				.semantics {
					contentDescription = "OpenMosh"
					onClick("Roll another look") { latestRoll(); true }
				},
		)
		Column(
			Modifier
				.align(Alignment.BottomCenter)
				.fillMaxWidth()
				.background(OpenMoshColors.Surface, PanelShape)
				.pointerInput(Unit) { detectTapGestures {} }
				.windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal))
				.padding(12.dp),
		) {
			SourceRows(sources)
		}
		Box(
			Modifier
				.align(Alignment.TopEnd)
				.safeDrawingPadding()
				.padding(8.dp)
				.background(OpenMoshColors.Surface.copy(alpha = 0.82f), CircleShape),
		) {
			BareIconButton(MoshIcons.Person, "Account", onAccount)
		}
		Toast(
			toast,
			Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 16.dp),
		)
	}
}

@Composable
fun SourceRows(sources: PictureSources) {
	Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
		sources.onCamera?.let { ActionRow(MoshIcons.Camera, "Live camera", it, on = sources.cameraOn) }
		sources.onTakePhoto?.let { ActionRow(MoshIcons.Shutter, "Take a photo", it) }
		ActionRow(MoshIcons.Photo, "Gallery", sources.onGallery)
		sources.onLastPhoto?.let { ActionRow(MoshIcons.Undo, "Last photo", it) }
	}
}

package com.openmosh.app

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

/** Where a picture comes from. Null leaves a source out. */
class PictureSources(
	val onCamera: (() -> Unit)?,
	val onTakePhoto: (() -> Unit)?,
	val onGallery: () -> Unit,
	val onLastPhoto: (() -> Unit)? = null,
	val cameraOn: Boolean = false,
)

/** The way in: the app's name over where to start. */
@Composable
fun HomeScreen(sources: PictureSources, account: Account?, toast: String?, onAccount: () -> Unit) {
	Box(
		Modifier
			.fillMaxSize()
			.background(OpenMoshColors.Ink)
			.safeDrawingPadding(),
	) {
		Column(Modifier.fillMaxSize().padding(12.dp)) {
			Box(
				contentAlignment = Alignment.Center,
				modifier = Modifier
					.weight(1f)
					.fillMaxWidth()
					.padding(12.dp),
			) {
				Wordmark()
			}
			SourceRows(sources)
			Spacer(Modifier.height(18.dp))
			ActionRow(
				icon = MoshIcons.Person,
				name = account?.nickname ?: "Account",
				onClick = onAccount,
				note = if (account == null) "Sign in to back up and share your presets" else "Signed in",
			)
		}
		Toast(
			toast,
			Modifier
				.align(Alignment.TopCenter)
				.padding(top = 16.dp),
		)
	}
}

/** The name in two lines, each as wide as the other. */
@Composable
private fun Wordmark() {
	Column(
		// Auto-sized text ignores its line height.
		verticalArrangement = Arrangement.spacedBy((-20).dp),
		modifier = Modifier.clearAndSetSemantics {
			contentDescription = "OpenMosh"
			heading()
		},
	) {
		for (word in listOf("OPEN", "MOSH")) {
			BasicText(
				text = word,
				style = OpenMoshType.BigValue.copy(
					color = OpenMoshColors.TextPrimary,
					textAlign = TextAlign.Center,
					letterSpacing = (-0.02).em,
				),
				softWrap = false,
				maxLines = 1,
				autoSize = TextAutoSize.StepBased(minFontSize = 24.sp, maxFontSize = 160.sp, stepSize = 0.25.sp),
				modifier = Modifier.fillMaxWidth(),
			)
		}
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

package com.openmosh.app

import android.graphics.Bitmap
import android.net.Uri
import android.widget.VideoView
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import java.io.File

sealed interface CapturedMedia {
	data class Photo(val bitmap: Bitmap) : CapturedMedia
	data class Video(val file: File) : CapturedMedia
}

/** What was just made, to save or share. A still photo comes in already being saved. */
@Composable
fun CapturePreview(
	media: CapturedMedia,
	saving: Boolean,
	savedUri: Uri?,
	toast: String? = null,
	onSave: () -> Unit,
	onOpenInGallery: () -> Unit,
	onShare: () -> Unit,
	onClose: () -> Unit,
) {
	BackHandler(onBack = onClose)
	val savedToGallery = savedUri != null
	val savedFolder = when (media) {
		is CapturedMedia.Photo -> ImageExporter.PHOTO_FOLDER
		is CapturedMedia.Video -> ImageExporter.VIDEO_FOLDER
	}

	Box(
		Modifier
			.fillMaxSize()
			.background(OpenMoshColors.Ink),
	) {
		when (media) {
			is CapturedMedia.Photo -> {
				val imageBitmap = remember(media.bitmap) { media.bitmap.asImageBitmap() }
				Image(
					bitmap = imageBitmap,
					contentDescription = "Captured photo",
					contentScale = ContentScale.Fit,
					modifier = Modifier.fillMaxSize(),
				)
			}

			is CapturedMedia.Video -> {
				var videoViewRef by remember { mutableStateOf<VideoView?>(null) }
				DisposableEffect(media.file) {
					onDispose {
						try { videoViewRef?.stopPlayback() } catch (_: Throwable) {}
					}
				}
				Box(
					contentAlignment = Alignment.Center,
					modifier = Modifier.fillMaxSize(),
				) {
					AndroidView(
						modifier = Modifier.fillMaxSize(),
						factory = { ctx ->
							VideoView(ctx).apply {
								videoViewRef = this
								setVideoURI(Uri.fromFile(media.file))
								setOnPreparedListener { mp ->
									mp.isLooping = true
									start()
								}
							}
						},
					)
				}
			}
		}

		Scrim(Alignment.TopCenter, 120, 0.6f)
		Scrim(Alignment.BottomCenter, 200, 0.8f)
		Box(
			Modifier
				.safeDrawingPadding()
				.padding(6.dp),
		) {
			BareIconButton(MoshIcons.Close, if (savedToGallery) "Close" else "Discard", onClose)
		}

		Toast(
			toast,
			Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 10.dp),
		)

		Column(
			horizontalAlignment = Alignment.CenterHorizontally,
			verticalArrangement = Arrangement.spacedBy(14.dp),
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.fillMaxWidth()
				.safeDrawingPadding()
				.padding(horizontal = 16.dp, vertical = 16.dp),
		) {
			AnimatedVisibility(savedToGallery, enter = fadeIn(), exit = fadeOut()) {
				StatusPill("Saved to $savedFolder") {
					Icon(MoshIcons.Check, contentDescription = null, tint = OpenMoshColors.Live, modifier = Modifier.size(18.dp))
				}
			}
			Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
				val half = Modifier.weight(1f)
				QuietPill("Share", onShare, half, MoshIcons.Share)
				if (savedToGallery) {
					QuietPill("Open", onOpenInGallery, half, MoshIcons.ExternalLink)
				} else {
					CommitPill(if (saving) "Saving…" else "Save", onSave, half, enabled = !saving)
				}
			}
		}
	}
}

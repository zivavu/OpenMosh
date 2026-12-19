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
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import java.io.File

sealed interface CapturedMedia {
	data class Photo(val bitmap: Bitmap) : CapturedMedia
	data class Video(val file: File) : CapturedMedia
}

/** Full-screen review overlay for a captured photo or recorded MP4 clip, with Save and Share. */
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

		// Top bar: close button + media kind pill
		Box(
			Modifier
				.fillMaxWidth()
				.align(Alignment.TopCenter)
				.background(Brush.verticalGradient(listOf(Color(0xA6000000), Color.Transparent)))
				.safeDrawingPadding()
				.padding(horizontal = 16.dp, vertical = 12.dp),
		) {
			TopIconButton(
				icon = MoshIcons.Close,
				contentDescription = "Discard",
				onClick = onClose,
			)
			Text(
				text = when (media) {
					is CapturedMedia.Photo -> "Photo"
					is CapturedMedia.Video -> "Video"
				},
				color = OpenMoshColors.TextPrimary,
				fontSize = 14.sp,
				fontWeight = FontWeight.SemiBold,
				modifier = Modifier.align(Alignment.Center),
			)
		}

		// Transient status toast while preview is open
		AnimatedVisibility(
			visible = toast != null,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(top = 64.dp),
		) {
			if (toast != null) {
				Text(
					text = toast,
					color = OpenMoshColors.TextPrimary,
					fontSize = 13.sp,
					fontWeight = FontWeight.Medium,
					modifier = Modifier
						.clip(RoundedCornerShape(999.dp))
						.background(OpenMoshColors.ScrimGlass)
						.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
						.padding(horizontal = 14.dp, vertical = 7.dp),
				)
			}
		}

		// Bottom bar: saved location pill + Save/Open in gallery + Share
		Column(
			horizontalAlignment = Alignment.CenterHorizontally,
			verticalArrangement = Arrangement.spacedBy(12.dp),
			modifier = Modifier
				.fillMaxWidth()
				.align(Alignment.BottomCenter)
				.background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC08080A))))
				.safeDrawingPadding()
				.padding(horizontal = 20.dp, vertical = 20.dp),
		) {
			AnimatedVisibility(
				visible = savedToGallery,
				enter = fadeIn(),
				exit = fadeOut(),
			) {
				Row(
					verticalAlignment = Alignment.CenterVertically,
					horizontalArrangement = Arrangement.spacedBy(6.dp),
					modifier = Modifier
						.clip(RoundedCornerShape(999.dp))
						.background(OpenMoshColors.ScrimGlass)
						.border(1.dp, OpenMoshColors.Live.copy(alpha = 0.5f), RoundedCornerShape(999.dp))
						.clickable(onClick = onOpenInGallery)
						.padding(horizontal = 14.dp, vertical = 7.dp),
				) {
					Icon(
						imageVector = MoshIcons.Check,
						contentDescription = null,
						tint = OpenMoshColors.Live,
						modifier = Modifier.size(15.dp),
					)
					Text(
						text = "Saved to $savedFolder",
						color = OpenMoshColors.TextPrimary,
						fontSize = 13.sp,
						fontWeight = FontWeight.Medium,
					)
				}
			}

			Row(
				horizontalArrangement = Arrangement.spacedBy(12.dp),
				verticalAlignment = Alignment.CenterVertically,
				modifier = Modifier.fillMaxWidth(),
			) {
				Row(
					horizontalArrangement = Arrangement.Center,
					verticalAlignment = Alignment.CenterVertically,
					modifier = Modifier
						.weight(1f)
						.height(50.dp)
						.clip(RoundedCornerShape(999.dp))
						.background(OpenMoshColors.Raised.copy(alpha = 0.94f))
						.border(
							width = 1.dp,
							color = if (savedToGallery) OpenMoshColors.Live else OpenMoshColors.LineStrong,
							shape = RoundedCornerShape(999.dp),
						)
						.clickable(
							enabled = !saving,
							onClick = if (savedToGallery) onOpenInGallery else onSave,
						),
				) {
					Icon(
						imageVector = if (savedToGallery) MoshIcons.ExternalLink else MoshIcons.Download,
						contentDescription = null,
						tint = if (savedToGallery) OpenMoshColors.Live else OpenMoshColors.TextPrimary,
						modifier = Modifier.size(19.dp),
					)
					Spacer(Modifier.width(8.dp))
					Text(
						text = when {
							savedToGallery -> "Open"
							saving -> "Saving..."
							else -> "Save"
						},
						color = if (savedToGallery) OpenMoshColors.Live else OpenMoshColors.TextPrimary,
						fontSize = 15.sp,
						fontWeight = FontWeight.SemiBold,
					)
				}

				Row(
					horizontalArrangement = Arrangement.Center,
					verticalAlignment = Alignment.CenterVertically,
					modifier = Modifier
						.weight(1f)
						.height(50.dp)
						.clip(RoundedCornerShape(999.dp))
						.background(OpenMoshColors.Live)
						.clickable(onClick = onShare),
				) {
					Icon(
						imageVector = MoshIcons.Share,
						contentDescription = null,
						tint = OpenMoshColors.Ink,
						modifier = Modifier.size(19.dp),
					)
					Spacer(Modifier.width(8.dp))
					Text(
						text = "Share",
						color = OpenMoshColors.Ink,
						fontSize = 15.sp,
						fontWeight = FontWeight.SemiBold,
					)
				}
			}
		}
	}
}

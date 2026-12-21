package com.openmosh.app

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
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
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Entry screen for picking between live camera, taking a still photo, or picking from the gallery. */
@Composable
fun HomeScreen(
	hasCamera: Boolean,
	toast: String?,
	onOpenCamera: () -> Unit,
	onTakePhoto: () -> Unit,
	onOpenGallery: () -> Unit,
) {
	Box(
		modifier = Modifier
			.fillMaxSize()
			.background(OpenMoshColors.Ink)
			.drawBehind {
				drawRect(
					Brush.radialGradient(
						colors = listOf(
							OpenMoshColors.Live.copy(alpha = 0.09f),
							OpenMoshColors.Mosh.copy(alpha = 0.04f),
							Color.Transparent,
						),
						center = Offset(size.width * 0.5f, 0f),
						radius = size.width * 1.15f,
					),
				)
			},
	) {
		Column(
			modifier = Modifier
				.fillMaxSize()
				.safeDrawingPadding()
				.padding(horizontal = 24.dp, vertical = 28.dp),
		) {
			Spacer(Modifier.weight(1f))

			Text(
				text = "OpenMosh",
				color = OpenMoshColors.TextPrimary,
				fontSize = 34.sp,
				fontWeight = FontWeight.Bold,
				letterSpacing = (-0.8).sp,
			)
			Spacer(Modifier.height(6.dp))
			Text(
				text = "Live glitch effects for camera and photos",
				color = OpenMoshColors.TextSecondary,
				fontSize = 14.sp,
			)

			Spacer(Modifier.height(36.dp))

			Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
				if (hasCamera) {
					InputSourceCard(
						icon = MoshIcons.Camera,
						accent = OpenMoshColors.Live,
						title = "Live camera",
						subtitle = "Mosh live video and record clips",
						highlighted = true,
						onClick = onOpenCamera,
					)
					InputSourceCard(
						icon = MoshIcons.Shutter,
						accent = OpenMoshColors.TextPrimary,
						title = "Take a photo",
						subtitle = "Snap a picture to mosh and mask any subject",
						highlighted = false,
						onClick = onTakePhoto,
					)
				}
				InputSourceCard(
					icon = MoshIcons.Photo,
					accent = OpenMoshColors.Mosh,
					title = "Gallery",
					subtitle = "Pick a photo from your device",
					highlighted = !hasCamera,
					onClick = onOpenGallery,
				)
			}

			Spacer(Modifier.weight(1.25f))
		}

		AnimatedVisibility(
			visible = toast != null,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.safeDrawingPadding()
				.padding(horizontal = 24.dp, vertical = 28.dp),
		) {
			if (toast != null) {
				Text(
					text = toast,
					color = OpenMoshColors.TextPrimary,
					fontSize = 13.sp,
					fontWeight = FontWeight.Medium,
					modifier = Modifier
						.clip(RoundedCornerShape(999.dp))
						.background(OpenMoshColors.Raised)
						.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
						.padding(horizontal = 16.dp, vertical = 9.dp),
				)
			}
		}
	}
}

@Composable
private fun InputSourceCard(
	icon: ImageVector,
	accent: Color,
	title: String,
	subtitle: String,
	highlighted: Boolean,
	onClick: () -> Unit,
) {
	val shape = RoundedCornerShape(20.dp)
	Row(
		verticalAlignment = Alignment.CenterVertically,
		modifier = Modifier
			.fillMaxWidth()
			.clip(shape)
			.background(OpenMoshColors.Raised)
			.border(
				width = 1.dp,
				color = if (highlighted) accent.copy(alpha = 0.45f) else OpenMoshColors.LineStrong,
				shape = shape,
			)
			.clickable(onClick = onClick)
			.padding(horizontal = 18.dp, vertical = 20.dp),
	) {
		Box(
			contentAlignment = Alignment.Center,
			modifier = Modifier
				.size(52.dp)
				.clip(RoundedCornerShape(14.dp))
				.background(accent.copy(alpha = 0.14f)),
		) {
			Icon(
				imageVector = icon,
				contentDescription = null,
				tint = accent,
				modifier = Modifier.size(24.dp),
			)
		}
		Spacer(Modifier.width(16.dp))
		Column(modifier = Modifier.weight(1f)) {
			Text(
				text = title,
				color = OpenMoshColors.TextPrimary,
				fontSize = 18.sp,
				fontWeight = FontWeight.SemiBold,
			)
			Spacer(Modifier.height(3.dp))
			Text(
				text = subtitle,
				color = OpenMoshColors.TextSecondary,
				fontSize = 13.sp,
			)
		}
	}
}

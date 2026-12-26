package com.openmosh.app

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathBuilder
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.unit.dp

/** Lightweight minimalist icons drawn on a 24x24 grid so the APK stays small. */
object MoshIcons {
	val Bookmark: ImageVector by lazy {
		icon("Bookmark") {
			stroke {
				moveTo(6f, 4f)
				lineTo(18f, 4f)
				lineTo(18f, 20f)
				lineTo(12f, 15.8f)
				lineTo(6f, 20f)
				close()
			}
		}
	}

	val BookmarkFilled: ImageVector by lazy {
		icon("BookmarkFilled") {
			fill {
				moveTo(6f, 4f)
				lineTo(18f, 4f)
				lineTo(18f, 20f)
				lineTo(12f, 15.8f)
				lineTo(6f, 20f)
				close()
			}
		}
	}

	val Sliders: ImageVector by lazy {
		icon("Sliders") {
			stroke {
				moveTo(4f, 6f); lineTo(20f, 6f)
				moveTo(4f, 12f); lineTo(20f, 12f)
				moveTo(4f, 18f); lineTo(20f, 18f)
			}
			fill {
				circle(9f, 6f, 2.1f)
				circle(15f, 12f, 2.1f)
				circle(10f, 18f, 2.1f)
			}
		}
	}

	val Download: ImageVector by lazy {
		icon("Download") {
			stroke {
				moveTo(12f, 4f); lineTo(12f, 15f)
				moveTo(7.5f, 10.5f); lineTo(12f, 15f); lineTo(16.5f, 10.5f)
				moveTo(5f, 19f); lineTo(19f, 19f)
			}
		}
	}

	val Share: ImageVector by lazy {
		icon("Share") {
			stroke {
				moveTo(12f, 15f); lineTo(12f, 4f)
				moveTo(7.5f, 8.5f); lineTo(12f, 4f); lineTo(16.5f, 8.5f)
				moveTo(5f, 14f); lineTo(5f, 19f); lineTo(19f, 19f); lineTo(19f, 14f)
			}
		}
	}

	val ExternalLink: ImageVector by lazy {
		icon("ExternalLink") {
			stroke {
				moveTo(14f, 5f); lineTo(19f, 5f); lineTo(19f, 10f)
				moveTo(11f, 13f); lineTo(19f, 5f)
				moveTo(18f, 14f); lineTo(18f, 19f); lineTo(5f, 19f); lineTo(5f, 6f); lineTo(10f, 6f)
			}
		}
	}

	val Photo: ImageVector by lazy {
		icon("Photo") {
			stroke {
				moveTo(4f, 5f); lineTo(20f, 5f); lineTo(20f, 19f); lineTo(4f, 19f); close()
				moveTo(4f, 15.5f); lineTo(9.2f, 10.8f); lineTo(13.5f, 14.8f); lineTo(16.2f, 12.2f); lineTo(20f, 16f)
			}
			fill { circle(15.5f, 9f, 1.3f) }
		}
	}

	val Camera: ImageVector by lazy {
		icon("Camera") {
			stroke {
				moveTo(3.5f, 8f); lineTo(7.5f, 8f); lineTo(9.2f, 5.5f); lineTo(14.8f, 5.5f)
				lineTo(16.5f, 8f); lineTo(20.5f, 8f); lineTo(20.5f, 18.5f); lineTo(3.5f, 18.5f); close()
			}
			stroke { circle(12f, 13f, 3.2f) }
		}
	}

	val FlipCamera: ImageVector by lazy {
		icon("FlipCamera") {
			stroke {
				moveTo(5f, 10f)
				arcTo(7f, 7f, 0f, isMoreThanHalf = false, isPositiveArc = true, 17.5f, 7.5f)
				moveTo(17.5f, 4.5f); lineTo(17.5f, 7.8f); lineTo(14.2f, 7.8f)
				moveTo(19f, 14f)
				arcTo(7f, 7f, 0f, isMoreThanHalf = false, isPositiveArc = true, 6.5f, 16.5f)
				moveTo(6.5f, 19.5f); lineTo(6.5f, 16.2f); lineTo(9.8f, 16.2f)
			}
		}
	}

	val Layers: ImageVector by lazy {
		icon("Layers") {
			stroke {
				moveTo(12f, 4f); lineTo(20f, 8.5f); lineTo(12f, 13f); lineTo(4f, 8.5f); close()
				moveTo(4f, 12.5f); lineTo(12f, 17f); lineTo(20f, 12.5f)
				moveTo(4f, 16.5f); lineTo(12f, 21f); lineTo(20f, 16.5f)
			}
		}
	}

	val Dice: ImageVector by lazy {
		icon("Dice") {
			stroke {
				moveTo(4.5f, 4.5f); lineTo(19.5f, 4.5f); lineTo(19.5f, 19.5f); lineTo(4.5f, 19.5f); close()
			}
			fill {
				circle(8.5f, 8.5f, 1.25f)
				circle(15.5f, 8.5f, 1.25f)
				circle(12f, 12f, 1.25f)
				circle(8.5f, 15.5f, 1.25f)
				circle(15.5f, 15.5f, 1.25f)
			}
		}
	}

	val Plus: ImageVector by lazy {
		icon("Plus") {
			stroke {
				moveTo(12f, 5f); lineTo(12f, 19f)
				moveTo(5f, 12f); lineTo(19f, 12f)
			}
		}
	}

	val Pencil: ImageVector by lazy {
		icon("Pencil") {
			stroke {
				moveTo(4.5f, 19.5f); lineTo(5.5f, 15.2f); lineTo(16.2f, 4.5f); lineTo(19.5f, 7.8f)
				lineTo(8.8f, 18.5f); close()
				moveTo(13.6f, 7.1f); lineTo(16.9f, 10.4f)
			}
		}
	}

	val Trash: ImageVector by lazy {
		icon("Trash") {
			stroke {
				moveTo(5f, 7f); lineTo(19f, 7f)
				moveTo(9f, 7f); lineTo(9.5f, 4.5f); lineTo(14.5f, 4.5f); lineTo(15f, 7f)
				moveTo(7f, 7f); lineTo(8f, 19.5f); lineTo(16f, 19.5f); lineTo(17f, 7f)
				moveTo(10.5f, 10.5f); lineTo(10.5f, 16f)
				moveTo(13.5f, 10.5f); lineTo(13.5f, 16f)
			}
		}
	}

	val Close: ImageVector by lazy {
		icon("Close") {
			stroke {
				moveTo(6f, 6f); lineTo(18f, 18f)
				moveTo(18f, 6f); lineTo(6f, 18f)
			}
		}
	}

	val Check: ImageVector by lazy {
		icon("Check") {
			stroke {
				moveTo(5f, 12.5f); lineTo(9.8f, 17.2f); lineTo(19f, 7f)
			}
		}
	}

	val Eye: ImageVector by lazy {
		icon("Eye") {
			stroke {
				moveTo(2.5f, 12f)
				quadTo(12f, 4.5f, 21.5f, 12f)
				quadTo(12f, 19.5f, 2.5f, 12f)
				close()
			}
			stroke { circle(12f, 12f, 2.8f) }
		}
	}

	val EyeOff: ImageVector by lazy {
		icon("EyeOff") {
			stroke {
				moveTo(2.5f, 12f)
				quadTo(12f, 4.5f, 21.5f, 12f)
				quadTo(12f, 19.5f, 2.5f, 12f)
				close()
				moveTo(4.5f, 4.5f); lineTo(19.5f, 19.5f)
			}
			stroke { circle(12f, 12f, 2.8f) }
		}
	}

	val Undo: ImageVector by lazy {
		icon("Undo") {
			stroke {
				moveTo(8f, 5f); lineTo(4f, 9f); lineTo(8f, 13f)
				moveTo(4f, 9f); lineTo(14f, 9f)
				arcTo(5.5f, 5.5f, 0f, isMoreThanHalf = false, isPositiveArc = true, 14f, 20f)
				lineTo(9f, 20f)
			}
		}
	}

	val Redo: ImageVector by lazy {
		icon("Redo") {
			stroke {
				moveTo(16f, 5f); lineTo(20f, 9f); lineTo(16f, 13f)
				moveTo(20f, 9f); lineTo(10f, 9f)
				arcTo(5.5f, 5.5f, 0f, isMoreThanHalf = false, isPositiveArc = false, 10f, 20f)
				lineTo(15f, 20f)
			}
		}
	}

	val Search: ImageVector by lazy {
		icon("Search") {
			stroke { circle(11f, 11f, 6f) }
			stroke { moveTo(15.5f, 15.5f); lineTo(20f, 20f) }
		}
	}

	val ChevronLeft: ImageVector by lazy {
		icon("ChevronLeft") {
			stroke { moveTo(14.5f, 6.5f); lineTo(9f, 12f); lineTo(14.5f, 17.5f) }
		}
	}

	val ChevronRight: ImageVector by lazy {
		icon("ChevronRight") {
			stroke { moveTo(9.5f, 6.5f); lineTo(15f, 12f); lineTo(9.5f, 17.5f) }
		}
	}

	val ChevronDown: ImageVector by lazy {
		icon("ChevronDown") {
			stroke {
				moveTo(6.5f, 9.5f); lineTo(12f, 15f); lineTo(17.5f, 9.5f)
			}
		}
	}

	val ChevronUp: ImageVector by lazy {
		icon("ChevronUp") {
			stroke {
				moveTo(6.5f, 14.5f); lineTo(12f, 9f); lineTo(17.5f, 14.5f)
			}
		}
	}

	val AudioBars: ImageVector by lazy {
		icon("AudioBars") {
			stroke {
				moveTo(5f, 15f); lineTo(5f, 19f)
				moveTo(9.5f, 8f); lineTo(9.5f, 19f)
				moveTo(14.5f, 5f); lineTo(14.5f, 19f)
				moveTo(19f, 11f); lineTo(19f, 19f)
			}
		}
	}

	val Mic: ImageVector by lazy {
		icon("Mic") {
			stroke {
				moveTo(9f, 6.5f)
				arcTo(3f, 3f, 0f, isMoreThanHalf = false, isPositiveArc = true, 15f, 6.5f)
				lineTo(15f, 11.5f)
				arcTo(3f, 3f, 0f, isMoreThanHalf = false, isPositiveArc = true, 9f, 11.5f)
				close()
				moveTo(6f, 11.5f)
				arcTo(6f, 6f, 0f, isMoreThanHalf = false, isPositiveArc = false, 18f, 11.5f)
				moveTo(12f, 17.5f); lineTo(12f, 20.5f)
				moveTo(9f, 20.5f); lineTo(15f, 20.5f)
			}
		}
	}

	val Music: ImageVector by lazy {
		icon("Music") {
			stroke {
				moveTo(9f, 17f); lineTo(9f, 6.5f); lineTo(19f, 4.5f); lineTo(19f, 15f)
			}
			stroke { circle(6.8f, 17.2f, 2.2f) }
			stroke { circle(16.8f, 15.2f, 2.2f) }
		}
	}

	val VideoClip: ImageVector by lazy {
		icon("VideoClip") {
			stroke {
				moveTo(4f, 6f); lineTo(20f, 6f); lineTo(20f, 18f); lineTo(4f, 18f); close()
			}
			fill {
				moveTo(10.2f, 9.2f); lineTo(15.6f, 12f); lineTo(10.2f, 14.8f); close()
			}
		}
	}

	val Play: ImageVector by lazy {
		icon("Play") {
			fill {
				moveTo(7.5f, 5.5f); lineTo(18.5f, 12f); lineTo(7.5f, 18.5f); close()
			}
		}
	}

	val Pause: ImageVector by lazy {
		icon("Pause") {
			stroke(width = 2.4f) {
				moveTo(8.5f, 6f); lineTo(8.5f, 18f)
				moveTo(15.5f, 6f); lineTo(15.5f, 18f)
			}
		}
	}

	val Replay: ImageVector by lazy {
		icon("Replay") {
			stroke {
				moveTo(6f, 11.5f)
				arcTo(6.5f, 6.5f, 0f, isMoreThanHalf = true, isPositiveArc = false, 8.2f, 6.8f)
				moveTo(6f, 5f); lineTo(6f, 9.2f); lineTo(10.2f, 9.2f)
			}
		}
	}

	val Crop: ImageVector by lazy {
		icon("Crop") {
			stroke {
				moveTo(7f, 3f); lineTo(7f, 17f); lineTo(21f, 17f)
				moveTo(3f, 7f); lineTo(17f, 7f); lineTo(17f, 21f)
			}
		}
	}

	val Timer: ImageVector by lazy {
		icon("Timer") {
			stroke { circle(12f, 13.5f, 7f) }
			stroke {
				moveTo(12f, 13.5f); lineTo(12f, 9.5f)
				moveTo(9.5f, 3f); lineTo(14.5f, 3f)
			}
		}
	}

	val Stack: ImageVector by lazy {
		icon("Stack") {
			stroke {
				moveTo(4f, 9f); lineTo(15f, 9f); lineTo(15f, 20f); lineTo(4f, 20f); close()
				moveTo(9f, 4f); lineTo(20f, 4f); lineTo(20f, 15f)
				moveTo(9.5f, 12f); lineTo(9.5f, 17f)
				moveTo(7f, 14.5f); lineTo(12f, 14.5f)
			}
		}
	}

	val Turn: ImageVector by lazy {
		icon("Turn") {
			stroke {
				moveTo(18f, 11.5f)
				arcTo(6.5f, 6.5f, 0f, isMoreThanHalf = true, isPositiveArc = true, 15.8f, 6.8f)
				moveTo(18f, 5f); lineTo(18f, 9.2f); lineTo(13.8f, 9.2f)
			}
		}
	}

	val Mirror: ImageVector by lazy {
		icon("Mirror") {
			stroke {
				moveTo(12f, 4f); lineTo(12f, 20f)
				moveTo(8.5f, 7f); lineTo(8.5f, 17f); lineTo(3.5f, 17f); close()
			}
			fill {
				moveTo(15.5f, 7f); lineTo(15.5f, 17f); lineTo(20.5f, 17f); close()
			}
		}
	}

	val PersonMask: ImageVector by lazy {
		icon("PersonMask") {
			stroke {
				// Corner frame
				moveTo(4f, 8f); lineTo(4f, 4f); lineTo(8f, 4f)
				moveTo(16f, 4f); lineTo(20f, 4f); lineTo(20f, 8f)
				moveTo(20f, 16f); lineTo(20f, 20f); lineTo(16f, 20f)
				moveTo(8f, 20f); lineTo(4f, 20f); lineTo(4f, 16f)
				// Person silhouette
				circle(12f, 9.2f, 2.5f)
				moveTo(7.4f, 17.5f)
				quadTo(12f, 13.4f, 16.6f, 17.5f)
			}
		}
	}

	val Person: ImageVector by lazy {
		icon("Person") {
			stroke {
				circle(12f, 8.2f, 3.7f)
				moveTo(4.8f, 20f)
				curveTo(5.4f, 16.2f, 8.3f, 14.4f, 12f, 14.4f)
				curveTo(15.7f, 14.4f, 18.6f, 16.2f, 19.2f, 20f)
			}
		}
	}

	val Globe: ImageVector by lazy {
		icon("Globe") {
			stroke {
				circle(12f, 12f, 8.5f)
				moveTo(3.5f, 12f); lineTo(20.5f, 12f)
				moveTo(12f, 3.5f)
				curveTo(7.6f, 8.6f, 7.6f, 15.4f, 12f, 20.5f)
				curveTo(16.4f, 15.4f, 16.4f, 8.6f, 12f, 3.5f)
			}
		}
	}

	val Lock: ImageVector by lazy {
		icon("Lock") {
			stroke {
				moveTo(5.5f, 11f); lineTo(18.5f, 11f); lineTo(18.5f, 20f); lineTo(5.5f, 20f); close()
				moveTo(8.2f, 11f); lineTo(8.2f, 7.8f)
				curveTo(8.2f, 2.9f, 15.8f, 2.9f, 15.8f, 7.8f)
				lineTo(15.8f, 11f)
			}
		}
	}

	val Flag: ImageVector by lazy {
		icon("Flag") {
			stroke {
				moveTo(6f, 20.5f); lineTo(6f, 4.5f); lineTo(18.5f, 4.5f); lineTo(15.5f, 9f)
				lineTo(18.5f, 13.5f); lineTo(6f, 13.5f)
			}
		}
	}

	val Shutter: ImageVector by lazy {
		icon("Shutter") {
			stroke { circle(12f, 12f, 8.5f) }
			fill { circle(12f, 12f, 4.6f) }
		}
	}

	private fun icon(name: String, block: ImageVector.Builder.() -> Unit): ImageVector =
		ImageVector.Builder(
			name = name,
			defaultWidth = 24.dp,
			defaultHeight = 24.dp,
			viewportWidth = 24f,
			viewportHeight = 24f,
		).apply(block).build()

	private fun ImageVector.Builder.stroke(width: Float = 1.9f, block: PathBuilder.() -> Unit) {
		path(
			stroke = SolidColor(Color.White),
			strokeLineWidth = width,
			strokeLineCap = StrokeCap.Round,
			strokeLineJoin = StrokeJoin.Round,
			pathBuilder = block,
		)
	}

	private fun ImageVector.Builder.fill(block: PathBuilder.() -> Unit) {
		path(fill = SolidColor(Color.White), pathBuilder = block)
	}

	private fun PathBuilder.circle(cx: Float, cy: Float, r: Float) {
		moveTo(cx - r, cy)
		arcTo(r, r, 0f, isMoreThanHalf = true, isPositiveArc = false, cx + r, cy)
		arcTo(r, r, 0f, isMoreThanHalf = true, isPositiveArc = false, cx - r, cy)
		close()
	}
}

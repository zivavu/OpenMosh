package com.openmosh.app

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyHorizontalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.InputTransformation
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.maxLengthTrim
import androidx.compose.foundation.text.input.rememberTextFieldState
import androidx.compose.foundation.text.input.setTextAndPlaceCursorAtEnd
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.openmosh.engine.CuratedMosh
import com.openmosh.engine.Effect
import com.openmosh.engine.EffectPack
import com.openmosh.engine.Param
import com.openmosh.engine.Uniforms
import com.openmosh.engine.gl.ChainLink
import java.util.Locale
import kotlin.math.floor
import kotlin.random.Random

private sealed interface ControlFocus {
	data object XyPad : ControlFocus
	data class SingleParam(val key: String) : ControlFocus
}

private class DragOrigin {
	var startX = 0.0
	var startY = 0.0
	var accumX = 0f
	var accumY = 0f
}

/**
 * Floating live-sculpting instrument that leaves the full screen unobstructed:
 * drag anywhere on the canvas to scrub the active effect's X/Y parameters (or any selected
 * range param), while a compact floating dock at the bottom handles chain & parameter switching.
 */
@Composable
fun TweakDeck(
	pack: EffectPack,
	links: List<ChainLink>,
	initialSelectedIndex: Int?,
	defaultPresetName: String,
	onChangeLinks: (List<ChainLink>) -> Unit,
	onSavePreset: (String) -> Unit,
	onPeekOriginalChange: (Boolean) -> Unit,
	onDismiss: () -> Unit,
) {
	val random = remember { Random(System.nanoTime()) }
	var selectedIndex by remember {
		mutableIntStateOf((initialSelectedIndex ?: 0).coerceIn(0, (links.size - 1).coerceAtLeast(0)))
	}
	var addingEffect by remember { mutableStateOf(links.isEmpty()) }
	var savingPreset by remember { mutableStateOf(false) }
	val presetNameState = rememberTextFieldState(defaultPresetName)
	val searchState = rememberTextFieldState("")
	var scrubbing by remember { mutableStateOf(false) }
	var touchPoint by remember { mutableStateOf<Offset?>(null) }

	val clampedIndex = selectedIndex.coerceIn(0, (links.size - 1).coerceAtLeast(0))
	val activeLink = links.getOrNull(clampedIndex)
	val xyPair = remember(activeLink?.effect?.id) {
		activeLink?.effect?.let(::xyParamsFor)
	}

	var focus by remember(activeLink?.effect?.id, clampedIndex) {
		val firstRange = xyPair?.first
		val initial: ControlFocus = when {
			xyPair?.second != null -> ControlFocus.XyPad
			firstRange != null -> ControlFocus.SingleParam(firstRange.key)
			activeLink?.effect?.params?.isNotEmpty() == true -> ControlFocus.SingleParam(activeLink.effect.params.first().key)
			else -> ControlFocus.XyPad
		}
		mutableStateOf(initial)
	}

	LaunchedEffect(links.size) {
		if (links.isEmpty()) {
			addingEffect = true
		} else if (selectedIndex >= links.size) {
			selectedIndex = links.lastIndex
		}
	}

	val latestLinks by rememberUpdatedState(links)
	val latestIndex by rememberUpdatedState(clampedIndex)
	val latestFocus by rememberUpdatedState(focus)
	val latestXy by rememberUpdatedState(xyPair)
	val latestOnChange by rememberUpdatedState(onChangeLinks)

	fun updateParams(vararg updates: Pair<String, Any>) {
		val list = latestLinks
		val idx = latestIndex
		val current = list.getOrNull(idx) ?: return
		val nextValues = current.values.toMutableMap()
		for ((k, v) in updates) nextValues[k] = v
		latestOnChange(list.toMutableList().apply { set(idx, current.copy(values = nextValues)) })
	}

	val singlePassEffects = remember(pack) {
		pack.effects.filter { it.isSupported }.sortedBy { it.name }
	}
	val curatedPool = remember(pack) { CuratedMosh.pool(pack) }

	fun addRandomEffect() {
		val existing = links.map { it.effect.id }.toSet()
		val candidates = curatedPool.filter { it.id !in existing }.ifEmpty { curatedPool }
		if (candidates.isEmpty()) return
		val picked = candidates[random.nextInt(candidates.size)]
		val added = ChainLink(picked, CuratedMosh.values(picked, random))
		val next = links + added
		onChangeLinks(next)
		selectedIndex = next.lastIndex
		addingEffect = false
		searchState.setTextAndPlaceCursorAtEnd("")
	}

	val chromeAlpha by animateFloatAsState(
		targetValue = if (scrubbing) 0.18f else 1f,
		label = "deckChromeAlpha",
	)
	val scrimAlpha by animateFloatAsState(
		targetValue = if (scrubbing) 0.45f else 1f,
		label = "deckScrimAlpha",
	)

	BackHandler {
		when {
			savingPreset -> savingPreset = false
			addingEffect && links.isNotEmpty() -> addingEffect = false
			else -> onDismiss()
		}
	}

	// Determine which X and Y params the open canvas currently drives.
	val canvasXParam: Param.Range? = when (val f = focus) {
		ControlFocus.XyPad -> xyPair?.first
		is ControlFocus.SingleParam ->
			(activeLink?.effect?.params?.find { it.key == f.key } as? Param.Range) ?: xyPair?.first
	}
	val canvasYParam: Param.Range? = when (val f = focus) {
		ControlFocus.XyPad -> xyPair?.second
		is ControlFocus.SingleParam -> {
			val selected = activeLink?.effect?.params?.find { it.key == f.key }
			if (selected is Param.Range) null else xyPair?.second
		}
	}

	Box(Modifier.fillMaxSize()) {
		// Full-screen direct-manipulation canvas behind the slim floating bars
		if (activeLink != null && !addingEffect) {
			val drag = remember { DragOrigin() }

			Box(
				Modifier
					.fillMaxSize()
					.pointerInput(activeLink.effect.id, clampedIndex) {
						detectDragGestures(
							onDragStart = { startOffset ->
								val current = latestLinks.getOrNull(latestIndex) ?: return@detectDragGestures
								val f = latestFocus
								val xy = latestXy
								val xParam = when (f) {
									ControlFocus.XyPad -> xy?.first
									is ControlFocus.SingleParam ->
										(current.effect.params.find { it.key == f.key } as? Param.Range) ?: xy?.first
								}
								val yParam = when (f) {
									ControlFocus.XyPad -> xy?.second
									is ControlFocus.SingleParam -> {
										val sel = current.effect.params.find { it.key == f.key }
										if (sel is Param.Range) null else xy?.second
									}
								}
								if (xParam == null && yParam == null) return@detectDragGestures
								drag.startX = xParam?.let { readRange(current, it) } ?: 0.0
								drag.startY = yParam?.let { readRange(current, it) } ?: 0.0
								drag.accumX = 0f
								drag.accumY = 0f
								touchPoint = startOffset
								scrubbing = true
							},
							onDragEnd = {
								scrubbing = false
								touchPoint = null
							},
							onDragCancel = {
								scrubbing = false
								touchPoint = null
							},
							onDrag = { change, dragAmount ->
								change.consume()
								touchPoint = change.position
								val current = latestLinks.getOrNull(latestIndex) ?: return@detectDragGestures
								val f = latestFocus
								val xy = latestXy
								val xParam = when (f) {
									ControlFocus.XyPad -> xy?.first
									is ControlFocus.SingleParam ->
										(current.effect.params.find { it.key == f.key } as? Param.Range) ?: xy?.first
								}
								val yParam = when (f) {
									ControlFocus.XyPad -> xy?.second
									is ControlFocus.SingleParam -> {
										val sel = current.effect.params.find { it.key == f.key }
										if (sel is Param.Range) null else xy?.second
									}
								}
								drag.accumX += dragAmount.x
								drag.accumY += dragAmount.y
								val spanX = (size.width * 0.72f).coerceAtLeast(240f)
								val spanY = (size.height * 0.55f).coerceAtLeast(240f)
								val edits = mutableListOf<Pair<String, Any>>()
								if (xParam != null) {
									val raw = drag.startX + (drag.accumX / spanX) * (xParam.max - xParam.min)
									edits += xParam.key to snapValue(raw, xParam)
								}
								if (yParam != null) {
									// Dragging up increases the value
									val raw = drag.startY + (-drag.accumY / spanY) * (yParam.max - yParam.min)
									edits += yParam.key to snapValue(raw, yParam)
								}
								if (edits.isNotEmpty()) updateParams(*edits.toTypedArray())
							},
						)
					},
			)

			// Minimal live crosshair reticle at the finger while scrubbing
			val point = touchPoint
			if (scrubbing && point != null) {
				Canvas(Modifier.fillMaxSize()) {
					val arm = 26.dp.toPx()
					val gap = 8.dp.toPx()
					val stroke = 1.25.dp.toPx()
					val lineColor = Color.White.copy(alpha = 0.45f)
					if (canvasXParam != null) {
						drawLine(lineColor, Offset(point.x - arm, point.y), Offset(point.x - gap, point.y), stroke, StrokeCap.Round)
						drawLine(lineColor, Offset(point.x + gap, point.y), Offset(point.x + arm, point.y), stroke, StrokeCap.Round)
					}
					if (canvasYParam != null) {
						drawLine(lineColor, Offset(point.x, point.y - arm), Offset(point.x, point.y - gap), stroke, StrokeCap.Round)
						drawLine(lineColor, Offset(point.x, point.y + gap), Offset(point.x, point.y + arm), stroke, StrokeCap.Round)
					}
					drawCircle(OpenMoshColors.Live, radius = 4.dp.toPx(), center = point)
				}
			}
		}

		// Top floating bar (Hold-to-peek Original on left, Save + Done on right)
		Box(
			Modifier
				.fillMaxWidth()
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(horizontal = 16.dp, vertical = 10.dp),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.SpaceBetween,
				modifier = Modifier
					.fillMaxWidth()
					.alpha(chromeAlpha),
			) {
				// Hold-to-peek original button
				Box(
					contentAlignment = Alignment.Center,
					modifier = Modifier
						.size(38.dp)
						.clip(CircleShape)
						.background(OpenMoshColors.ScrimGlass)
						.border(1.dp, OpenMoshColors.LineStrong, CircleShape)
						.pointerInput(Unit) {
							detectTapGestures(
								onPress = {
									onPeekOriginalChange(true)
									try {
										tryAwaitRelease()
									} finally {
										onPeekOriginalChange(false)
									}
								},
							)
						},
				) {
					Icon(
						imageVector = MoshIcons.Eye,
						contentDescription = "Hold to view original",
						tint = OpenMoshColors.TextPrimary,
						modifier = Modifier.size(19.dp),
					)
				}

				Row(
					verticalAlignment = Alignment.CenterVertically,
					horizontalArrangement = Arrangement.spacedBy(8.dp),
				) {
					if (links.isNotEmpty()) {
						Text(
							text = "Save",
							color = OpenMoshColors.Live,
							fontSize = 13.sp,
							fontWeight = FontWeight.SemiBold,
							modifier = Modifier
								.clip(RoundedCornerShape(999.dp))
								.background(OpenMoshColors.ScrimGlass)
								.border(1.dp, OpenMoshColors.Live.copy(alpha = 0.7f), RoundedCornerShape(999.dp))
								.clickable {
									presetNameState.setTextAndPlaceCursorAtEnd(defaultPresetName)
									savingPreset = !savingPreset
								}
								.padding(horizontal = 14.dp, vertical = 9.dp),
						)
					}
					TopIconButton(
						icon = MoshIcons.Check,
						contentDescription = "Done",
						tint = OpenMoshColors.TextPrimary,
						onClick = onDismiss,
					)
				}
			}

			// Floating live readout pill while scrubbing on canvas or ruler
			AnimatedVisibility(
				visible = scrubbing && activeLink != null && (canvasXParam != null || canvasYParam != null),
				enter = fadeIn(),
				exit = fadeOut(),
				modifier = Modifier.align(Alignment.Center),
			) {
				if (activeLink != null) {
					val readout = buildString {
						if (canvasXParam != null) {
							append(canvasXParam.label)
							append(" ")
							append(formatRangeValue(readRange(activeLink, canvasXParam), canvasXParam.step))
						}
						if (canvasYParam != null) {
							if (isNotEmpty()) append("   ·   ")
							append(canvasYParam.label)
							append(" ")
							append(formatRangeValue(readRange(activeLink, canvasYParam), canvasYParam.step))
						}
					}
					Text(
						text = readout,
						color = OpenMoshColors.TextPrimary,
						fontSize = 13.sp,
						fontWeight = FontWeight.SemiBold,
						modifier = Modifier
							.clip(RoundedCornerShape(999.dp))
							.background(OpenMoshColors.Ink.copy(alpha = 0.85f))
							.border(1.dp, OpenMoshColors.Live.copy(alpha = 0.65f), RoundedCornerShape(999.dp))
							.padding(horizontal = 14.dp, vertical = 7.dp),
					)
				}
			}
		}

		// Slim floating preset-name bar when tapping Save
		AnimatedVisibility(
			visible = savingPreset && !scrubbing,
			enter = fadeIn(),
			exit = fadeOut(),
			modifier = Modifier
				.align(Alignment.TopCenter)
				.safeDrawingPadding()
				.padding(start = 16.dp, end = 16.dp, top = 58.dp),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.spacedBy(8.dp),
				modifier = Modifier
					.fillMaxWidth()
					.clip(RoundedCornerShape(14.dp))
					.background(OpenMoshColors.Surface.copy(alpha = 0.94f))
					.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(14.dp))
					.padding(horizontal = 12.dp, vertical = 8.dp),
			) {
				BasicTextField(
					state = presetNameState,
					lineLimits = TextFieldLineLimits.SingleLine,
					inputTransformation = InputTransformation.maxLengthTrim(36),
					textStyle = TextStyle(
						color = OpenMoshColors.TextPrimary,
						fontSize = 14.sp,
						fontWeight = FontWeight.Medium,
					),
					cursorBrush = SolidColor(OpenMoshColors.Live),
					decorator = { inner ->
						Box(Modifier.fillMaxWidth()) {
							if (presetNameState.text.isEmpty()) {
								Text("Preset name", color = OpenMoshColors.TextMuted, fontSize = 14.sp)
							}
							inner()
						}
					},
					modifier = Modifier.weight(1f),
				)
				Text(
					text = "Save",
					color = OpenMoshColors.Ink,
					fontSize = 13.sp,
					fontWeight = FontWeight.SemiBold,
					modifier = Modifier
						.clip(RoundedCornerShape(999.dp))
						.background(OpenMoshColors.Live)
						.clickable {
							val clean = presetNameState.text.toString().trim().ifEmpty { defaultPresetName }
							onSavePreset(clean)
							savingPreset = false
						}
						.padding(horizontal = 12.dp, vertical = 6.dp),
				)
				Box(
					contentAlignment = Alignment.Center,
					modifier = Modifier
						.size(28.dp)
						.clip(CircleShape)
						.clickable { savingPreset = false },
				) {
					Icon(
						imageVector = MoshIcons.Close,
						contentDescription = "Cancel",
						tint = OpenMoshColors.TextSecondary,
						modifier = Modifier.size(16.dp),
					)
				}
			}
		}

		// Compact bottom floating deck (stays slim so >80% of the artwork remains visible!)
		Column(
			verticalArrangement = Arrangement.spacedBy(8.dp),
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.fillMaxWidth()
				.background(
					Brush.verticalGradient(
						listOf(
							Color.Transparent,
							Color(0xCC08080A).copy(alpha = 0.8f * scrimAlpha),
							Color(0xEB08080A).copy(alpha = 0.92f * scrimAlpha),
						),
					),
				)
				.safeDrawingPadding()
				.padding(top = 18.dp, bottom = 12.dp),
		) {
			// Row 1: Effect chain strip + Add / Reroll / Remove
			Row(
				verticalAlignment = Alignment.CenterVertically,
				modifier = Modifier
					.fillMaxWidth()
					.alpha(chromeAlpha)
					.padding(horizontal = 14.dp),
			) {
				LazyRow(
					horizontalArrangement = Arrangement.spacedBy(6.dp),
					verticalAlignment = Alignment.CenterVertically,
					modifier = Modifier.weight(1f),
				) {
					itemsIndexed(links, key = { idx, link -> "${link.effect.id}-$idx" }) { idx, link ->
						val selected = !addingEffect && idx == clampedIndex
						Text(
							text = link.effect.name,
							color = if (selected) OpenMoshColors.TextPrimary else OpenMoshColors.TextSecondary,
							fontSize = 13.sp,
							fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
							maxLines = 1,
							modifier = Modifier
								.clip(RoundedCornerShape(999.dp))
								.background(
									if (selected) OpenMoshColors.Raised.copy(alpha = 0.92f)
									else OpenMoshColors.PillGlass,
								)
								.border(
									width = if (selected) 1.5.dp else 1.dp,
									color = if (selected) OpenMoshColors.Live else OpenMoshColors.LineStrong,
									shape = RoundedCornerShape(999.dp),
								)
								.clickable {
									addingEffect = false
									selectedIndex = idx
								}
								.padding(horizontal = 12.dp, vertical = 6.dp),
						)
					}
					item(key = "add-btn") {
						Box(
							contentAlignment = Alignment.Center,
							modifier = Modifier
								.size(32.dp)
								.clip(CircleShape)
								.background(
									if (addingEffect) OpenMoshColors.Live else OpenMoshColors.PillGlass,
								)
								.border(
									1.dp,
									if (addingEffect) OpenMoshColors.Live else OpenMoshColors.LineStrong,
									CircleShape,
								)
								.clickable { addingEffect = !addingEffect },
						) {
							Icon(
								imageVector = if (addingEffect) MoshIcons.Close else MoshIcons.Plus,
								contentDescription = if (addingEffect) "Close picker" else "Add effect",
								tint = if (addingEffect) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
								modifier = Modifier.size(16.dp),
							)
						}
					}
					item(key = "add-random-btn") {
						Row(
							verticalAlignment = Alignment.CenterVertically,
							horizontalArrangement = Arrangement.spacedBy(4.dp),
							modifier = Modifier
								.height(32.dp)
								.clip(RoundedCornerShape(999.dp))
								.background(OpenMoshColors.PillGlass)
								.border(1.dp, OpenMoshColors.Mosh.copy(alpha = 0.55f), RoundedCornerShape(999.dp))
								.clickable { addRandomEffect() }
								.padding(horizontal = 10.dp),
						) {
							Icon(
								imageVector = MoshIcons.Dice,
								contentDescription = "Add random effect",
								tint = OpenMoshColors.Mosh,
								modifier = Modifier.size(14.dp),
							)
							Text(
								text = "Random",
								color = OpenMoshColors.Mosh,
								fontSize = 12.sp,
								fontWeight = FontWeight.Medium,
							)
						}
					}
				}

				if (activeLink != null && !addingEffect) {
					Spacer(Modifier.width(8.dp))
					SmallDeckIconButton(
						icon = MoshIcons.Dice,
						contentDescription = "Reroll ${activeLink.effect.name}",
						tint = OpenMoshColors.Mosh,
						onClick = {
							val fresh = ChainLink(activeLink.effect, CuratedMosh.values(activeLink.effect, random))
							onChangeLinks(links.toMutableList().apply { set(clampedIndex, fresh) })
						},
					)
					Spacer(Modifier.width(6.dp))
					SmallDeckIconButton(
						icon = MoshIcons.Trash,
						contentDescription = "Remove ${activeLink.effect.name}",
						tint = OpenMoshColors.TextSecondary,
						onClick = {
							val next = links.toMutableList().apply { removeAt(clampedIndex) }
							onChangeLinks(next)
							if (next.isNotEmpty() && selectedIndex >= next.size) {
								selectedIndex = next.lastIndex
							}
						},
					)
				}
			}

			// Row 2: Either compact 2-row effect browser OR focused single-param / XY control strip
			if (addingEffect) {
				InlineAddEffectStrip(
					effects = singlePassEffects,
					searchState = searchState,
					onPick = { effect ->
						val next = links + ChainLink(effect, effect.defaults())
						onChangeLinks(next)
						selectedIndex = next.lastIndex
						addingEffect = false
						searchState.setTextAndPlaceCursorAtEnd("")
					},
				)
			} else if (activeLink != null) {
				val hasSync = activeLink.effect.params.any { it.key == "sync" }
				val beatSynced = hasSync && activeLink.values["sync"]?.toString() == "beat"
				val params = activeLink.effect.params.filter { p ->
					when {
						beatSynced && p.key == "speed" -> false
						hasSync && !beatSynced && p.key == "division" -> false
						else -> true
					}
				}
				val hasXy = xyPair?.second != null

				// Sub-row 2a: Parameter selector strip
				LazyRow(
					contentPadding = PaddingValues(horizontal = 14.dp),
					horizontalArrangement = Arrangement.spacedBy(6.dp),
					verticalAlignment = Alignment.CenterVertically,
					modifier = Modifier.alpha(chromeAlpha),
				) {
					if (hasXy) {
						item(key = "xy-chip") {
							val active = focus is ControlFocus.XyPad
							Text(
								text = "XY",
								color = if (active) OpenMoshColors.Ink else OpenMoshColors.Mosh,
								fontSize = 12.sp,
								fontWeight = FontWeight.SemiBold,
								modifier = Modifier
									.clip(RoundedCornerShape(8.dp))
									.background(if (active) OpenMoshColors.Mosh else OpenMoshColors.PillGlass)
									.border(
										1.dp,
										if (active) OpenMoshColors.Mosh else OpenMoshColors.Mosh.copy(alpha = 0.45f),
										RoundedCornerShape(8.dp),
									)
									.clickable { focus = ControlFocus.XyPad }
									.padding(horizontal = 10.dp, vertical = 5.dp),
							)
						}
					}
					items(params, key = { it.key }) { param ->
						val selected = (focus as? ControlFocus.SingleParam)?.key == param.key
						val rawValue = activeLink.values[param.key] ?: param.defaultValue
						ParamChip(
							param = param,
							value = rawValue,
							selected = selected,
							onClick = { focus = ControlFocus.SingleParam(param.key) },
						)
					}
				}

				// Sub-row 2b: Focused single control (40dp tall)
				Box(
					Modifier
						.fillMaxWidth()
						.padding(horizontal = 14.dp),
				) {
					when (val f = focus) {
						ControlFocus.XyPad -> {
							val x = xyPair?.first
							val y = xyPair?.second
							if (x != null && y != null) {
								XyHintBar(
									xLabel = x.label,
									xValue = formatRangeValue(readRange(activeLink, x), x.step),
									yLabel = y.label,
									yValue = formatRangeValue(readRange(activeLink, y), y.step),
									onSelectX = { focus = ControlFocus.SingleParam(x.key) },
									onSelectY = { focus = ControlFocus.SingleParam(y.key) },
								)
							}
						}

						is ControlFocus.SingleParam -> {
							val param = params.find { it.key == f.key }
							if (param != null) {
								val rawValue = activeLink.values[param.key] ?: param.defaultValue
								when (param) {
									is Param.Range -> {
										val current = readRange(activeLink, param)
										TickRulerDial(
											param = param,
											value = current,
											onScrubbingChange = { scrubbing = it },
											onChange = { updateParams(param.key to it) },
										)
									}

									is Param.Select -> {
										val selected = rawValue.toString()
										LazyRow(
											horizontalArrangement = Arrangement.spacedBy(6.dp),
											verticalAlignment = Alignment.CenterVertically,
											modifier = Modifier.height(40.dp),
										) {
											items(param.options, key = { it.value }) { opt ->
												val active = opt.value == selected
												Text(
													text = opt.label,
													color = if (active) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
													fontSize = 12.sp,
													fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium,
													modifier = Modifier
														.clip(RoundedCornerShape(999.dp))
														.background(
															if (active) OpenMoshColors.Live else OpenMoshColors.Raised,
														)
														.border(
															1.dp,
															if (active) OpenMoshColors.Live else OpenMoshColors.LineStrong,
															RoundedCornerShape(999.dp),
														)
														.clickable { updateParams(param.key to opt.value) }
														.padding(horizontal = 12.dp, vertical = 7.dp),
												)
											}
										}
									}

									is Param.Checkbox -> {
										val checked = ((rawValue as? Number)?.toDouble() ?: 0.0) >= 0.5
										Row(
											verticalAlignment = Alignment.CenterVertically,
											horizontalArrangement = Arrangement.spacedBy(8.dp),
											modifier = Modifier.height(40.dp),
										) {
											ToggleOptionPill("Off", selected = !checked) {
												updateParams(param.key to 0.0)
											}
											ToggleOptionPill("On", selected = checked) {
												updateParams(param.key to 1.0)
											}
										}
									}

									is Param.Color -> {
										val currentHex = rawValue.toString().lowercase(Locale.US)
										val swatches = remember(currentHex) {
											if (COLOR_SWATCHES.any { it.equals(currentHex, ignoreCase = true) }) COLOR_SWATCHES
											else listOf(currentHex) + COLOR_SWATCHES
										}
										LazyRow(
											horizontalArrangement = Arrangement.spacedBy(9.dp),
											verticalAlignment = Alignment.CenterVertically,
											modifier = Modifier.height(40.dp),
										) {
											items(swatches, key = { it }) { hex ->
												val (r, g, b) = Uniforms.hexToVec3(hex)
												val active = hex.equals(currentHex, ignoreCase = true)
												Box(
													modifier = Modifier
														.size(28.dp)
														.clip(CircleShape)
														.background(Color(r, g, b))
														.border(
															width = if (active) 2.5.dp else 1.dp,
															color = if (active) OpenMoshColors.Live else OpenMoshColors.LineStrong,
															shape = CircleShape,
														)
														.clickable { updateParams(param.key to hex) },
												)
											}
										}
									}
								}
							}
						}
					}
				}
			}
		}
	}
}

@Composable
private fun InlineAddEffectStrip(
	effects: List<Effect>,
	searchState: androidx.compose.foundation.text.input.TextFieldState,
	onPick: (Effect) -> Unit,
) {
	val query = searchState.text.toString()
	val filtered = remember(effects, query) {
		val q = query.trim()
		if (q.isEmpty()) effects
		else effects.filter { it.name.contains(q, ignoreCase = true) }
	}
	Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
		Row(
			verticalAlignment = Alignment.CenterVertically,
			modifier = Modifier
				.fillMaxWidth()
				.padding(horizontal = 14.dp)
				.clip(RoundedCornerShape(10.dp))
				.background(OpenMoshColors.Raised.copy(alpha = 0.9f))
				.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(10.dp))
				.padding(horizontal = 12.dp, vertical = 8.dp),
		) {
			BasicTextField(
				state = searchState,
				lineLimits = TextFieldLineLimits.SingleLine,
				textStyle = TextStyle(color = OpenMoshColors.TextPrimary, fontSize = 13.sp),
				cursorBrush = SolidColor(OpenMoshColors.Live),
				decorator = { inner ->
					Box(Modifier.fillMaxWidth()) {
						if (query.isEmpty()) {
							Text("Filter effects", color = OpenMoshColors.TextMuted, fontSize = 13.sp)
						}
						inner()
					}
				},
				modifier = Modifier.weight(1f),
			)
			if (query.isNotEmpty()) {
				Icon(
					imageVector = MoshIcons.Close,
					contentDescription = "Clear filter",
					tint = OpenMoshColors.TextSecondary,
					modifier = Modifier
						.size(16.dp)
						.clickable { searchState.setTextAndPlaceCursorAtEnd("") },
				)
			}
		}
		LazyHorizontalGrid(
			rows = GridCells.Fixed(2),
			contentPadding = PaddingValues(horizontal = 14.dp),
			horizontalArrangement = Arrangement.spacedBy(6.dp),
			verticalArrangement = Arrangement.spacedBy(6.dp),
			modifier = Modifier
				.fillMaxWidth()
				.height(74.dp),
		) {
			items(filtered, key = { it.id }) { effect ->
				Box(
					contentAlignment = Alignment.CenterStart,
					modifier = Modifier
						.clip(RoundedCornerShape(9.dp))
						.background(OpenMoshColors.Raised.copy(alpha = 0.88f))
						.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(9.dp))
						.clickable { onPick(effect) }
						.padding(horizontal = 12.dp),
				) {
					Text(
						text = effect.name,
						color = OpenMoshColors.TextPrimary,
						fontSize = 12.sp,
						fontWeight = FontWeight.Medium,
						maxLines = 1,
						overflow = TextOverflow.Ellipsis,
					)
				}
			}
		}
	}
}

@Composable
private fun ParamChip(
	param: Param,
	value: Any,
	selected: Boolean,
	onClick: () -> Unit,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		horizontalArrangement = Arrangement.spacedBy(5.dp),
		modifier = Modifier
			.clip(RoundedCornerShape(8.dp))
			.background(if (selected) OpenMoshColors.Raised else OpenMoshColors.PillGlass)
			.border(
				1.dp,
				if (selected) OpenMoshColors.Live else OpenMoshColors.Line,
				RoundedCornerShape(8.dp),
			)
			.clickable(onClick = onClick)
			.padding(horizontal = 9.dp, vertical = 5.dp),
	) {
		Text(
			text = param.label,
			color = if (selected) OpenMoshColors.TextPrimary else OpenMoshColors.TextSecondary,
			fontSize = 12.sp,
			fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
			maxLines = 1,
		)
		when (param) {
			is Param.Range -> {
				val n = (value as? Number)?.toDouble()?.coerceIn(param.min, param.max) ?: param.default
				Text(
					text = formatRangeValue(n, param.step),
					color = if (selected) OpenMoshColors.Live else OpenMoshColors.TextMuted,
					fontSize = 11.sp,
					fontWeight = FontWeight.Medium,
				)
			}

			is Param.Color -> {
				val (r, g, b) = Uniforms.hexToVec3(value.toString())
				Box(
					Modifier
						.size(11.dp)
						.clip(CircleShape)
						.background(Color(r, g, b))
						.border(1.dp, OpenMoshColors.LineStrong, CircleShape),
				)
			}

			is Param.Checkbox -> {
				val on = ((value as? Number)?.toDouble() ?: 0.0) >= 0.5
				Text(
					text = if (on) "On" else "Off",
					color = if (on) OpenMoshColors.Live else OpenMoshColors.TextMuted,
					fontSize = 11.sp,
					fontWeight = FontWeight.Medium,
				)
			}

			is Param.Select -> {
				val label = param.options.find { it.value == value.toString() }?.label ?: value.toString()
				Text(
					text = label,
					color = if (selected) OpenMoshColors.Live else OpenMoshColors.TextMuted,
					fontSize = 11.sp,
					fontWeight = FontWeight.Medium,
					maxLines = 1,
				)
			}
		}
	}
}

@Composable
private fun XyHintBar(
	xLabel: String,
	xValue: String,
	yLabel: String,
	yValue: String,
	onSelectX: () -> Unit,
	onSelectY: () -> Unit,
) {
	Row(
		verticalAlignment = Alignment.CenterVertically,
		horizontalArrangement = Arrangement.SpaceBetween,
		modifier = Modifier
			.fillMaxWidth()
			.height(40.dp)
			.clip(RoundedCornerShape(10.dp))
			.background(OpenMoshColors.Raised.copy(alpha = 0.72f))
			.border(1.dp, OpenMoshColors.Line, RoundedCornerShape(10.dp))
			.padding(horizontal = 12.dp),
	) {
		Text(
			text = "Drag photo",
			color = OpenMoshColors.TextMuted,
			fontSize = 12.sp,
			fontWeight = FontWeight.Medium,
		)
		Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
			Text(
				text = "X $xLabel $xValue",
				color = OpenMoshColors.TextPrimary,
				fontSize = 12.sp,
				fontWeight = FontWeight.Medium,
				modifier = Modifier.clickable(onClick = onSelectX),
			)
			Text(
				text = "Y $yLabel $yValue",
				color = OpenMoshColors.Mosh,
				fontSize = 12.sp,
				fontWeight = FontWeight.Medium,
				modifier = Modifier.clickable(onClick = onSelectY),
			)
		}
	}
}

/** Precision horizontal tick-ruler dial: drag to scrub, tap to jump, double-tap to reset to default. */
@Composable
private fun TickRulerDial(
	param: Param.Range,
	value: Double,
	onScrubbingChange: (Boolean) -> Unit,
	onChange: (Double) -> Unit,
) {
	val latestParam by rememberUpdatedState(param)
	val latestOnChange by rememberUpdatedState(onChange)
	val latestOnScrub by rememberUpdatedState(onScrubbingChange)
	val span = (param.max - param.min).coerceAtLeast(1e-9)
	val fraction = ((value - param.min) / span).toFloat().coerceIn(0f, 1f)
	val defaultFraction = ((param.default - param.min) / span).toFloat().coerceIn(0f, 1f)

	Box(
		modifier = Modifier
			.fillMaxWidth()
			.height(40.dp)
			.clip(RoundedCornerShape(10.dp))
			.background(OpenMoshColors.Raised.copy(alpha = 0.78f))
			.border(1.dp, OpenMoshColors.LineStrong, RoundedCornerShape(10.dp))
			.pointerInput(param.key) {
				detectTapGestures(
					onTap = { pos ->
						val p = latestParam
						val pad = 14.dp.toPx()
						val usable = (size.width - pad * 2f).coerceAtLeast(1f)
						val t = ((pos.x - pad) / usable).coerceIn(0f, 1f)
						latestOnChange(snapValue(p.min + t * (p.max - p.min), p))
					},
					onDoubleTap = {
						latestOnChange(latestParam.default)
					},
				)
			}
			.pointerInput(param.key) {
				detectHorizontalDragGestures(
					onDragStart = { latestOnScrub(true) },
					onDragEnd = { latestOnScrub(false) },
					onDragCancel = { latestOnScrub(false) },
					onHorizontalDrag = { change, _ ->
						change.consume()
						val p = latestParam
						val pad = 14.dp.toPx()
						val usable = (size.width - pad * 2f).coerceAtLeast(1f)
						val t = ((change.position.x - pad) / usable).coerceIn(0f, 1f)
						latestOnChange(snapValue(p.min + t * (p.max - p.min), p))
					},
				)
			},
	) {
		Canvas(Modifier.fillMaxSize()) {
			val pad = 14.dp.toPx()
			val usable = (size.width - pad * 2f).coerceAtLeast(1f)
			val cy = size.height / 2f
			val ticks = 32
			for (i in 0..ticks) {
				val t = i.toFloat() / ticks
				val x = pad + t * usable
				val major = i % 8 == 0
				val halfH = if (major) 9.dp.toPx() else 5.dp.toPx()
				drawLine(
					color = Color.White.copy(alpha = if (major) 0.28f else 0.14f),
					start = Offset(x, cy - halfH),
					end = Offset(x, cy + halfH),
					strokeWidth = 1.dp.toPx(),
					cap = StrokeCap.Round,
				)
			}

			val defX = pad + defaultFraction * usable
			val curX = pad + fraction * usable

			// Active span from default (or zero) to current value
			drawLine(
				color = OpenMoshColors.Live.copy(alpha = 0.55f),
				start = Offset(defX, cy),
				end = Offset(curX, cy),
				strokeWidth = 3.dp.toPx(),
				cap = StrokeCap.Round,
			)

			// Subtle default marker dot
			drawCircle(
				color = OpenMoshColors.TextSecondary,
				radius = 2.5.dp.toPx(),
				center = Offset(defX, cy + 12.dp.toPx()),
			)

			// Current value needle
			drawLine(
				color = OpenMoshColors.Live,
				start = Offset(curX, cy - 12.dp.toPx()),
				end = Offset(curX, cy + 12.dp.toPx()),
				strokeWidth = 2.6.dp.toPx(),
				cap = StrokeCap.Round,
			)
		}
	}
}

@Composable
private fun ToggleOptionPill(label: String, selected: Boolean, onClick: () -> Unit) {
	Text(
		text = label,
		color = if (selected) OpenMoshColors.Ink else OpenMoshColors.TextPrimary,
		fontSize = 12.sp,
		fontWeight = FontWeight.SemiBold,
		modifier = Modifier
			.clip(RoundedCornerShape(999.dp))
			.background(if (selected) OpenMoshColors.Live else OpenMoshColors.Raised)
			.border(1.dp, if (selected) OpenMoshColors.Live else OpenMoshColors.LineStrong, RoundedCornerShape(999.dp))
			.clickable(onClick = onClick)
			.padding(horizontal = 16.dp, vertical = 8.dp),
	)
}

@Composable
private fun SmallDeckIconButton(
	icon: androidx.compose.ui.graphics.vector.ImageVector,
	contentDescription: String,
	tint: Color,
	onClick: () -> Unit,
) {
	Box(
		contentAlignment = Alignment.Center,
		modifier = Modifier
			.size(32.dp)
			.clip(CircleShape)
			.background(OpenMoshColors.PillGlass)
			.border(1.dp, OpenMoshColors.LineStrong, CircleShape)
			.clickable(onClick = onClick),
	) {
		Icon(
			imageVector = icon,
			contentDescription = contentDescription,
			tint = tint,
			modifier = Modifier.size(16.dp),
		)
	}
}

/** Picks the best X (primary amount) and Y (secondary visual) range params for an effect's XY pad. */
private fun xyParamsFor(effect: Effect): Pair<Param.Range?, Param.Range?> {
	val ranges = effect.params.filterIsInstance<Param.Range>()
	if (ranges.isEmpty()) return null to null
	val amountKey = effect.curation?.amount?.key
	val primary = ranges.find { it.key == amountKey } ?: ranges.first()
	val others = ranges.filter { it.key != primary.key }
	val secondary = others.firstOrNull { it.key != "speed" } ?: others.firstOrNull()
	return primary to secondary
}

private fun readRange(link: ChainLink, param: Param.Range): Double =
	(link.values[param.key] as? Number)?.toDouble()?.coerceIn(param.min, param.max) ?: param.default

private fun snapValue(v: Double, p: Param.Range): Double {
	val clamped = v.coerceIn(p.min, p.max)
	if (p.step <= 0.0) return clamped
	return (floor((clamped - p.min) / p.step + 0.5) * p.step + p.min).coerceIn(p.min, p.max)
}

private fun formatRangeValue(value: Double, step: Double): String = when {
	step >= 1.0 -> String.format(Locale.US, "%.0f", value)
	step >= 0.1 -> String.format(Locale.US, "%.1f", value)
	else -> String.format(Locale.US, "%.2f", value)
}

private val COLOR_SWATCHES = listOf(
	"#000000",
	"#ffffff",
	"#6ee7c0",
	"#c6a2ea",
	"#ff5f56",
	"#f2d15c",
	"#00ffea",
	"#ff2a85",
	"#002aff",
	"#ffaa00",
	"#120428",
	"#00194d",
)

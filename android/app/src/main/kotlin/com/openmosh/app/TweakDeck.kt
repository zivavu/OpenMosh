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
import androidx.compose.foundation.text.input.TextFieldLineLimits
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

/** Floating bottom tweak deck; tap outside it to finish editing. */
@Composable
fun TweakDeck(
	pack: EffectPack,
	links: List<ChainLink>,
	initialSelectedIndex: Int?,
	onChangeLinks: (List<ChainLink>) -> Unit,
	onPeekOriginalChange: (Boolean) -> Unit,
	onDismiss: () -> Unit,
) {
	val random = remember { Random(System.nanoTime()) }
	var selectedIndex by remember {
		mutableIntStateOf((initialSelectedIndex ?: 0).coerceIn(0, (links.size - 1).coerceAtLeast(0)))
	}
	var addingEffect by remember { mutableStateOf(links.isEmpty()) }
	val searchState = rememberTextFieldState("")
	var scrubbing by remember { mutableStateOf(false) }

	val clampedIndex = selectedIndex.coerceIn(0, (links.size - 1).coerceAtLeast(0))
	val activeLink = links.getOrNull(clampedIndex)
	val activeParams = remember(activeLink?.effect?.id, activeLink?.values) {
		val link = activeLink ?: return@remember emptyList<Param>()
		val hasSync = link.effect.params.any { it.key == "sync" }
		val beatSynced = hasSync && link.values["sync"]?.toString() == "beat"
		link.effect.params.filter { p ->
			when {
				beatSynced && p.key == "speed" -> false
				hasSync && !beatSynced && p.key == "division" -> false
				else -> true
			}
		}
	}

	var selectedParamKey by remember(activeLink?.effect?.id, clampedIndex) {
		mutableStateOf(activeLink?.let { defaultParamKeyFor(it.effect, activeParams) })
	}
	val activeParam = activeParams.find { it.key == selectedParamKey } ?: activeParams.firstOrNull()
	val activeRangeParam = activeParam as? Param.Range

	LaunchedEffect(links.size) {
		if (links.isEmpty()) {
			addingEffect = true
		} else if (selectedIndex >= links.size) {
			selectedIndex = links.lastIndex
		}
	}

	val latestLinks by rememberUpdatedState(links)
	val latestIndex by rememberUpdatedState(clampedIndex)
	val latestOnChange by rememberUpdatedState(onChangeLinks)
	val latestOnDismiss by rememberUpdatedState(onDismiss)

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
			addingEffect && links.isNotEmpty() -> addingEffect = false
			else -> onDismiss()
		}
	}

	Box(Modifier.fillMaxSize()) {
		Box(
			Modifier
				.fillMaxSize()
				.pointerInput(Unit) {
					detectTapGestures(onTap = { latestOnDismiss() })
				},
		)

		// Top floating bar (Hold-to-peek Original on left, Done on right)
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

				TopIconButton(
					icon = MoshIcons.Check,
					contentDescription = "Done",
					tint = OpenMoshColors.TextPrimary,
					onClick = onDismiss,
				)
			}

			// Floating live readout pill while scrubbing the ruler
			AnimatedVisibility(
				visible = scrubbing && activeLink != null && activeRangeParam != null,
				enter = fadeIn(),
				exit = fadeOut(),
				modifier = Modifier.align(Alignment.Center),
			) {
				if (activeLink != null && activeRangeParam != null) {
					val readout = "${activeRangeParam.label} ${formatRangeValue(readRange(activeLink, activeRangeParam), activeRangeParam.step)}"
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

		// Compact bottom floating deck
		Column(
			verticalArrangement = Arrangement.spacedBy(8.dp),
			modifier = Modifier
				.align(Alignment.BottomCenter)
				.fillMaxWidth()
				.pointerInput(Unit) { detectTapGestures {} }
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

			// Row 2: Either compact 2-row effect browser OR focused single-param control strip
			if (addingEffect) {
				InlineAddEffectStrip(
					effects = singlePassEffects,
					searchState = searchState,
					onAddRandom = ::addRandomEffect,
					onPick = { effect ->
						val next = links + ChainLink(effect, effect.defaults())
						onChangeLinks(next)
						selectedIndex = next.lastIndex
						addingEffect = false
						searchState.setTextAndPlaceCursorAtEnd("")
					},
				)
			} else if (activeLink != null && activeParams.isNotEmpty()) {
				// Sub-row 2a: Parameter selector strip
				LazyRow(
					contentPadding = PaddingValues(horizontal = 14.dp),
					horizontalArrangement = Arrangement.spacedBy(6.dp),
					verticalAlignment = Alignment.CenterVertically,
					modifier = Modifier.alpha(chromeAlpha),
				) {
					items(activeParams, key = { it.key }) { param ->
						val selected = activeParam?.key == param.key
						val rawValue = activeLink.values[param.key] ?: param.defaultValue
						ParamChip(
							param = param,
							value = rawValue,
							selected = selected,
							onClick = { selectedParamKey = param.key },
						)
					}
				}

				// Sub-row 2b: Focused single control (40dp tall)
				Box(
					Modifier
						.fillMaxWidth()
						.padding(horizontal = 14.dp),
				) {
					if (activeParam != null) {
						val rawValue = activeLink.values[activeParam.key] ?: activeParam.defaultValue
						when (activeParam) {
							is Param.Range -> {
								val current = readRange(activeLink, activeParam)
								TickRulerDial(
									param = activeParam,
									value = current,
									onScrubbingChange = { scrubbing = it },
									onChange = { updateParams(activeParam.key to it) },
								)
							}

							is Param.Select -> {
								val selected = rawValue.toString()
								LazyRow(
									horizontalArrangement = Arrangement.spacedBy(6.dp),
									verticalAlignment = Alignment.CenterVertically,
									modifier = Modifier.height(40.dp),
								) {
									items(activeParam.options, key = { it.value }) { opt ->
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
												.clickable { updateParams(activeParam.key to opt.value) }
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
										updateParams(activeParam.key to 0.0)
									}
									ToggleOptionPill("On", selected = checked) {
										updateParams(activeParam.key to 1.0)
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
												.clickable { updateParams(activeParam.key to hex) },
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

@Composable
private fun InlineAddEffectStrip(
	effects: List<Effect>,
	searchState: androidx.compose.foundation.text.input.TextFieldState,
	onAddRandom: () -> Unit,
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
			horizontalArrangement = Arrangement.spacedBy(8.dp),
			modifier = Modifier
				.fillMaxWidth()
				.padding(horizontal = 14.dp),
		) {
			Row(
				verticalAlignment = Alignment.CenterVertically,
				modifier = Modifier
					.weight(1f)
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
			Row(
				verticalAlignment = Alignment.CenterVertically,
				horizontalArrangement = Arrangement.spacedBy(5.dp),
				modifier = Modifier
					.height(34.dp)
					.clip(RoundedCornerShape(10.dp))
					.background(OpenMoshColors.Raised.copy(alpha = 0.9f))
					.border(1.dp, OpenMoshColors.Mosh.copy(alpha = 0.65f), RoundedCornerShape(10.dp))
					.clickable(onClick = onAddRandom)
					.padding(horizontal = 11.dp),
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
					fontWeight = FontWeight.SemiBold,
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

private fun defaultParamKeyFor(effect: Effect, params: List<Param>): String? {
	val amountKey = effect.curation?.amount?.key
	if (amountKey != null && params.any { it.key == amountKey }) return amountKey
	return params.firstOrNull { it is Param.Range }?.key ?: params.firstOrNull()?.key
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

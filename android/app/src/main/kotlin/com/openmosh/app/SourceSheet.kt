package com.openmosh.app

import androidx.compose.runtime.Composable

/** The home screen's choices, reachable from the feed. */
@Composable
fun SourceSheet(sources: PictureSources, onDismiss: () -> Unit) =
	MoshSheet("Picture", onDismiss) { SourceRows(sources) }

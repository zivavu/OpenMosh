package com.openmosh.app

import com.openmosh.engine.gl.ChainLink

enum class FeedTab { RANDOM, PRESETS }

enum class CaptureMode { PHOTO, VIDEO }

/** One page in either feed: its rendered chain and optional preset metadata. */
data class FeedItem(
	val id: String,
	val links: List<ChainLink>,
	val title: String? = null,
	val author: String? = null,
	val presetId: String? = null,
	/** Set on a preset someone else made public. */
	val shared: SharedPreset? = null,
)

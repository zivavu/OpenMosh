/** The rows behind the shortcuts modal, in one place so every mode lists a gesture
 * the same way. Keys in a row are alternatives; descriptions stay one short line. */

export interface ShortcutRow {
	keys: string[];
	description: string;
}

export interface ShortcutGroup {
	title: string;
	shortcuts: ShortcutRow[];
}

const MOSH: ShortcutRow = {
	keys: ["←", "→"],
	description: "Previous or next mosh; → past the newest rolls a fresh one",
};

const UNDO: ShortcutRow[] = [
	{ keys: ["Ctrl/Cmd+Z"], description: "Undo" },
	{ keys: ["Ctrl/Cmd+Shift+Z", "Ctrl/Cmd+Y"], description: "Redo" },
];

const SAVE_FRAME: ShortcutRow = {
	keys: ["Ctrl/Cmd+S"],
	description: "Save the frame on screen as an image",
};

const SAVE_PROJECT: ShortcutRow = {
	keys: ["Ctrl/Cmd+Shift+S"],
	description: "Save the whole project as a file",
};

const FULLSCREEN: ShortcutRow = {
	keys: ["F"],
	description: "Fullscreen preview; Esc leaves it",
};

const COMPARE: ShortcutRow = {
	keys: ["B"],
	description: "Hold to see the picture without effects",
};

const SHORTCUTS: ShortcutRow = { keys: ["?"], description: "This list" };

const SLOW_SLIDER: ShortcutRow = {
	keys: ["Ctrl/Cmd+Drag a slider"],
	description: "Move it slowly, for small changes",
};

/** The shared axis: every lane is the ruler, and the view is one viewport. */
const timelineGroup = (wheelScrollsLanes: boolean): ShortcutGroup => ({
	title: "Timeline",
	shortcuts: [
		{
			keys: ["Click empty space"],
			description: "Put the start marker there; playback begins from it",
		},
		{ keys: ["Drag empty space"], description: "Scrub" },
		{
			keys: ["Drag a song handle"],
			description: "Trim the playback span; dbl-click a handle resets it",
		},
		...(wheelScrollsLanes
			? [
					{ keys: ["Scroll"], description: "Scroll the lanes up and down" },
					{
						keys: ["Ctrl/Cmd+Scroll", "Scroll over the ruler"],
						description: "Zoom around the playhead, or the cursor",
					},
				]
			: [
					{
						keys: ["Scroll"],
						description: "Zoom around the playhead, or the cursor",
					},
				]),
		{ keys: ["Shift+Scroll"], description: "Pan" },
		{ keys: ["+", "-"], description: "Zoom one notch" },
		{
			keys: ["\\"],
			description:
				"Fit the selected clips in view; again, or with none selected, the whole project",
		},
		{
			keys: ["C"],
			description: "Follow the playhead, or stop; a pan or scrub stops it too",
		},
		{
			keys: ["D"],
			description: "Put the start marker where playback is, and keep playing",
		},
		{
			keys: ["↑", "↓"],
			description: "Move the start marker to the previous or next clip edge",
		},
		{
			keys: ["Home", "End"],
			description: "Move the start marker to the start or end",
		},
	],
});

/** Selection and editing that every clip lane answers the same way (text, media,
 * FX), so it is listed once. */
const CLIP_ROWS: ShortcutRow[] = [
	{
		keys: ["Click"],
		description: "Select a clip and open its panel; click it again to deselect",
	},
	{
		keys: ["Shift+Click"],
		description:
			"Select every clip between it and the last one picked, across the lanes in between too",
	},
	{
		keys: ["Ctrl/Cmd+Shift+Click"],
		description: "Add or remove one clip from the selection",
	},
	{
		keys: ["Shift+Drag"],
		description:
			"Box-select the clips it touches, and on media lanes the joins inside it. Over a single lane it picks the keys inside too; Delete removes those keys first, then the clips",
	},
	{ keys: ["Esc"], description: "Deselect" },
	{
		keys: ["Dbl-click", "Ctrl/Cmd+Click"],
		description:
			"Add a clip in empty lane space; on a media lane it shows the neighbouring clip's media, previewed while Ctrl is held",
	},
	{ keys: ["Ctrl/Cmd+Click a clip"], description: "Split it at the cursor" },
	{
		keys: ["S"],
		description:
			"Split the clip under the playhead on the lane you last touched",
	},
	{
		keys: ["Drag"],
		description:
			"Move the selection; media and FX clips can cross to another lane",
	},
	{ keys: ["Drag an edge"], description: "Trim one clip" },
	{
		keys: ["Ctrl/Cmd+Drag"],
		description: "Move or trim slowly, for fine placement",
	},
	{ keys: ["Drag a boundary"], description: "Trim both clips it joins" },
	{
		keys: ["Alt+Drag"],
		description: "Hold the snap off (edges, beats, marker)",
	},
	{
		keys: ["Ctrl/Cmd+C"],
		description: "Copy the selected clips",
	},
	{
		keys: ["Ctrl/Cmd+V"],
		description:
			"Give the selected clips the copied clip's effects, fades and volume, on any lane; their own media, words and sound stay. With none selected, stamp copies at the start marker on the lane you last touched",
	},
	{ keys: ["Delete", "Backspace"], description: "Delete the selection" },
	{
		keys: ["Click a join on a media lane"],
		description:
			"Set its transition; clicking one of several selected edits them all",
	},
	{
		keys: ["Shift+Click a join on a media lane"],
		description: "Add or remove it from the selected joins",
	},
	{
		keys: ["Drag a selected join"],
		description: "Move every selected join together",
	},
	{
		keys: ["Ctrl/Cmd+C", "Ctrl/Cmd+V"],
		description:
			"With only joins selected, copy their cuts and transitions; paste by clicking where the first lands",
	},
	{
		keys: ["R"],
		description:
			"Repeat the selected clips in the preview, or stop; the export isn't affected",
	},
	{ keys: ["Dbl-click a lane name"], description: "Rename the lane" },
	{
		keys: ["Right-click a diamond in the panel"],
		description:
			"Stop animating the setting, or group it with others so one curve moves them all",
	},
	{
		keys: ["Hold a keyed slider while playing"],
		description: "Records its moves as keys, thinned to a few when you let go",
	},
	{
		keys: ["Click a key"],
		description: "Select it and move the playhead there",
	},
	{
		keys: ["Shift+Click a key"],
		description: "Select every key between it and the last one picked",
	},
	{
		keys: ["Ctrl/Cmd+Click a key"],
		description: "Add it to the selection or take it out",
	},
	{
		keys: ["Drag a key"],
		description:
			"Move the selected keys. They snap to beats, or to the grid with Keys on beat on; hold Alt to place them freely",
	},
	{
		keys: ["Ctrl/Cmd+Drag a key"],
		description: "Move the selected keys slowly",
	},
	{ keys: ["Delete on a key"], description: "Delete the selected keys" },
	{
		keys: ["← → on a key"],
		description:
			"Nudge the selected keys a frame, or one grid line with Keys on beat on; with Shift, a beat",
	},
	{
		keys: ["↑ ↓ on a key in a setting row"],
		description: "Nudge their value a step; with Shift, ten steps",
	},
	{
		keys: ["Ctrl/Cmd+C on a key"],
		description:
			"Copy the selected keys; Ctrl/Cmd+V pastes them at the playhead on the selected clip",
	},
	{
		keys: ["J", "K"],
		description:
			"Move the playhead to the previous or next key of the selected clip, or of any clip",
	},
	{
		keys: ["Drag a key in a setting row"],
		description: "Move it in time and value; Shift keeps it to one direction",
	},
	{
		keys: ["Dbl-click a setting row"],
		description: "Add a key there; how high you click sets its value",
	},
	{
		keys: ["Dbl-click a key in a setting row"],
		description: "Type its time and value",
	},
	{
		keys: ["Right-click a key"],
		description:
			"Ease the selected keys, type their value, delete them, simplify, or repeat them on the beat",
	},
];

const CLIPS: ShortcutGroup = { title: "Clips", shortcuts: CLIP_ROWS };

/** Every clip carries its own chain, so in the editor the arrows mosh the selected
 * one: a clip row, not an editor row. */
const CLIP_MOSH: ShortcutRow = {
	keys: MOSH.keys,
	description:
		"Previous or next mosh of the selected clip; → past the newest rolls a fresh one. Nothing selected, nothing rolls",
};

const MEDIA_LANES: ShortcutGroup = {
	title: "Media lanes",
	shortcuts: [
		{
			keys: ["Click a thumb"],
			description: "Preview it full size; ← → step through, Esc closes",
		},
		{
			keys: ["Enter on a thumb"],
			description: "Show it on the selected clips",
		},
		{ keys: ["Drag a thumb onto a clip"], description: "Show it on that clip" },
		{ keys: ["Drag a thumb into a gap"], description: "Add a clip showing it" },
	],
};

export function editorShortcutGroups(opts: {
	sequence: boolean;
	text: boolean;
	media: boolean;
}): ShortcutGroup[] {
	const { sequence, text, media } = opts;
	return [
		{
			title: "Editor",
			shortcuts: [
				{
					keys: ["Space"],
					description: "Play or pause, from the start marker",
				},
				FULLSCREEN,
				COMPARE,
				...(sequence
					? []
					: [
							MOSH,
							{
								keys: ["V"],
								description: "Bake the current frame as the new source",
							},
						]),
				SLOW_SLIDER,
				...UNDO,
				SAVE_FRAME,
				SAVE_PROJECT,
				SHORTCUTS,
			],
		},
		timelineGroup(sequence),
		...(sequence
			? [{ title: "Clips", shortcuts: [CLIP_MOSH, ...CLIP_ROWS] }]
			: text || media
				? [CLIPS]
				: []),
		...(media ? [MEDIA_LANES] : []),
	];
}

export function slideshowShortcutGroups(opts: {
	text: boolean;
}): ShortcutGroup[] {
	return [
		{
			title: "Slideshow",
			shortcuts: [
				{ keys: ["Space"], description: "Play or pause the preview" },
				{ keys: ["Esc"], description: "Stop the preview" },
				FULLSCREEN,
				COMPARE,
				MOSH,
				SLOW_SLIDER,
				...UNDO,
				SAVE_FRAME,
				SAVE_PROJECT,
				SHORTCUTS,
			],
		},
		timelineGroup(false),
		{
			title: "Segments",
			shortcuts: [
				{ keys: ["Click"], description: "Select a segment" },
				{ keys: ["Shift+Drag"], description: "Rectangle-select boundaries" },
				{ keys: ["Esc"], description: "Deselect, or cancel a paste" },
				{
					keys: ["Ctrl/Cmd+Click"],
					description: "Create or split a segment at the cursor",
				},
				{
					keys: ["S"],
					description:
						"Split the segment under the playhead, or a text clip if you last touched a text lane",
				},
				{ keys: ["Ctrl/Cmd+C"], description: "Copy the selected boundaries" },
				{
					keys: ["Ctrl/Cmd+V"],
					description: "Paste by clicking where the first one lands",
				},
				{
					keys: ["Delete", "Backspace"],
					description: "Delete the selection; over a dot, merge its segments",
				},
			],
		},
		...(opts.text ? [CLIPS] : []),
	];
}

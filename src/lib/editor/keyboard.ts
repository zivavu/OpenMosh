import { isModalKeyboardOpen } from "../modal-keyboard";
import { isInteractiveTarget, isTextEntryTarget } from "./shortcut-target";

export interface KeyboardActions {
	save: () => void;
	/** Ctrl/Cmd+Shift+S: save the whole project as a file. */
	saveProject: () => void;
	/** → : step forward through the mosh history, or roll a new mosh at its top. */
	mosh: () => void;
	/** ← : step back through the mosh history. */
	undoMosh: () => void;
	/** Ctrl/Cmd+Z: undo an edit (effects panel / timeline), never a mosh. */
	undo: () => void;
	redo: () => void;
	reInput: () => void;
	toggleFullscreen: () => void;
	toggleFollowPlayhead: () => void;
	/** D: the start marker to where playback is. */
	markStartHere: () => void;
	/** Space: the master transport (a track, a video, or a still's own clock). */
	togglePlay: () => void;
	/** R: repeat the selected clips in the preview, or stop. */
	toggleRepeat: () => void;
	/** S: cut the clip under the playhead on the lane last touched. */
	splitAtPlayhead: () => void;
	zoomTimeline: (inward: boolean) => void;
	/** \ : frame the selected clips, or the whole project. */
	frameTimeline?: () => void;
	/** ↑/↓: the start marker to the previous or next edit point. */
	jumpEdit?: (direction: -1 | 1) => void;
	/** Home/End: the start marker to the project's start or end. */
	jumpToEnd?: (end: "start" | "end") => void;
	/** ?: the shortcuts sheet. */
	showShortcuts?: () => void;
	/** J/K: the playhead to the previous or next key. */
	stepKey?: (direction: -1 | 1) => void;
	/** B, held: the preview without effects. */
	compare?: () => void;
}

export function createKeyboardHandler(
	actions: KeyboardActions,
): (e: KeyboardEvent) => void {
	// Held, the arrows step at most once a frame: a repeat landing before the last step
	// has drawn is dropped, so a slow roll can't queue up and freeze the app.
	let stepDrawn = true;
	const stepOncePerFrame = (e: KeyboardEvent, step: () => void) => {
		if (e.repeat && !stepDrawn) return;
		stepDrawn = false;
		requestAnimationFrame(() => (stepDrawn = true));
		step();
	};

	return (e: KeyboardEvent) => {
		// An overlay (the media lightbox) has the keyboard.
		if (isModalKeyboardOpen()) return;

		const key = e.key.toLowerCase();
		const mod = e.ctrlKey || e.metaKey;

		if (key === "s" && mod) {
			e.preventDefault();
			if (e.shiftKey) actions.saveProject();
			else actions.save();
			return;
		}

		// Undo/redo reach the app even while a dropdown or slider holds focus, but not a text field.
		if (mod && (key === "y" || (key === "z" && e.shiftKey))) {
			if (isTextEntryTarget(e.target)) return;
			e.preventDefault();
			actions.redo();
			return;
		}
		if (mod && key === "z") {
			if (isTextEntryTarget(e.target)) return;
			e.preventDefault();
			actions.undo();
			return;
		}

		// Space is the transport whatever holds focus: a focused dropdown would otherwise
		// swallow it and reopen its menu. A text field is the exception (space types a space).
		if (e.key === " ") {
			if (isTextEntryTarget(e.target)) return;
			e.preventDefault();
			// Held, it would flick play and pause on every repeat.
			if (!e.repeat) actions.togglePlay();
			return;
		}

		// Bare keys belong to whichever control has focus, if any.
		if (isInteractiveTarget(e.target)) return;

		if (e.key === "?" && actions.showShortcuts) {
			e.preventDefault();
			actions.showShortcuts();
			return;
		}

		if (e.key === "ArrowRight") {
			e.preventDefault();
			stepOncePerFrame(e, actions.mosh);
		} else if (e.key === "ArrowLeft") {
			e.preventDefault();
			stepOncePerFrame(e, actions.undoMosh);
		} else if (key === "v" && !mod && !e.altKey) {
			e.preventDefault();
			// A full-size bake per repeat would stack frames and Undo toasts.
			if (!e.repeat) actions.reInput();
		} else if (key === "f" && !mod && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			actions.toggleFullscreen();
		} else if (key === "c" && !mod && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			actions.toggleFollowPlayhead();
		} else if (key === "d" && !mod && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			actions.markStartHere();
		} else if (key === "r" && !mod && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			actions.toggleRepeat();
		} else if (
			(key === "j" || key === "k") &&
			actions.stepKey &&
			!mod &&
			!e.altKey &&
			!e.shiftKey
		) {
			e.preventDefault();
			actions.stepKey(key === "j" ? -1 : 1);
		} else if (key === "s" && !mod && !e.altKey && !e.shiftKey) {
			e.preventDefault();
			actions.splitAtPlayhead();
		} else if (
			key === "b" &&
			actions.compare &&
			!mod &&
			!e.altKey &&
			!e.shiftKey
		) {
			e.preventDefault();
			actions.compare();
		} else if (!mod && (e.key === "+" || e.key === "=")) {
			// "=" as well as "+": "+" needs Shift on most layouts, and other apps zoom on the unshifted key.
			e.preventDefault();
			actions.zoomTimeline(true);
		} else if (!mod && (e.key === "-" || e.key === "_")) {
			e.preventDefault();
			actions.zoomTimeline(false);
		} else if (!mod && e.key === "\\" && actions.frameTimeline) {
			e.preventDefault();
			actions.frameTimeline();
		} else if (
			(e.key === "ArrowUp" || e.key === "ArrowDown") &&
			actions.jumpEdit &&
			!mod &&
			!e.altKey &&
			!e.shiftKey
		) {
			e.preventDefault();
			actions.jumpEdit(e.key === "ArrowUp" ? -1 : 1);
		} else if ((e.key === "Home" || e.key === "End") && actions.jumpToEnd) {
			e.preventDefault();
			actions.jumpToEnd(e.key === "Home" ? "start" : "end");
		}
	};
}

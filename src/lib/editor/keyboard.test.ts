import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { pushModalKeyboard } from "../modal-keyboard";
import { FakeInput, FakeSelect, installFakeDom } from "../testing/fake-dom";
import { createKeyboardHandler, type KeyboardActions } from "./keyboard";
import { editorShortcutGroups } from "./shortcut-groups";

let removeFakeDom = () => {};
beforeAll(() => (removeFakeDom = installFakeDom()));
afterAll(() => removeFakeDom());

let frames: (() => void)[] = [];
const globals = globalThis as Record<string, unknown>;
const realFrame = globals.requestAnimationFrame;
beforeAll(() => {
	globals.requestAnimationFrame = (job: () => void) => frames.push(job);
});
afterAll(() => {
	globals.requestAnimationFrame = realFrame;
});
const drawFrame = () => {
	const due = frames;
	frames = [];
	for (const job of due) job();
};

const textField = () => new FakeInput("text");
const slider = () => new FakeInput("range");

function setup(withStepKey = true) {
	const calls: string[] = [];
	const call = (name: string) => () => calls.push(name);
	const actions: KeyboardActions = {
		save: call("save"),
		saveProject: call("saveProject"),
		mosh: call("mosh"),
		undoMosh: call("undoMosh"),
		undo: call("undo"),
		redo: call("redo"),
		reInput: call("reInput"),
		toggleFullscreen: call("fullscreen"),
		toggleFollowPlayhead: call("follow"),
		markStartHere: call("markStart"),
		togglePlay: call("play"),
		toggleRepeat: call("repeat"),
		splitAtPlayhead: call("split"),
		compare: call("compare"),
		frameTimeline: call("frame"),
		jumpEdit: (dir) => calls.push(dir < 0 ? "prevEdit" : "nextEdit"),
		jumpToEnd: (end) => calls.push(end),
		showShortcuts: call("shortcuts"),
		zoomTimeline: (inward) => calls.push(inward ? "zoomIn" : "zoomOut"),
		stepKey: withStepKey
			? (dir) => calls.push(dir < 0 ? "prevKey" : "nextKey")
			: undefined,
	};
	const handle = createKeyboardHandler(actions);
	const press = (
		key: string,
		opts: Partial<{
			ctrl: boolean;
			meta: boolean;
			shift: boolean;
			alt: boolean;
			repeat: boolean;
			target: unknown;
		}> = {},
	) => {
		let prevented = false;
		handle({
			key,
			ctrlKey: !!opts.ctrl,
			metaKey: !!opts.meta,
			shiftKey: !!opts.shift,
			altKey: !!opts.alt,
			repeat: !!opts.repeat,
			target: opts.target ?? null,
			preventDefault: () => (prevented = true),
		} as unknown as KeyboardEvent);
		return prevented;
	};
	return { calls, press };
}

describe("editor keyboard", () => {
	test("held arrows step at most once a frame, and a fresh press always steps", () => {
		const { calls, press } = setup();
		press("ArrowRight");
		press("ArrowRight", { repeat: true });
		press("ArrowRight", { repeat: true });
		expect(calls).toEqual(["mosh"]);
		drawFrame();
		press("ArrowRight", { repeat: true });
		press("ArrowLeft");
		expect(calls).toEqual(["mosh", "mosh", "undoMosh"]);
	});

	test("bare keys reach their actions", () => {
		const { calls, press } = setup();
		for (const key of ["ArrowRight", "ArrowLeft", "v", "f", "c", "d", "r"]) {
			press(key);
		}
		for (const key of ["j", "k", "s", "b", "+", "=", "-", "_", "\\", " "])
			press(key);
		for (const key of ["ArrowUp", "ArrowDown", "Home", "End", "?"]) press(key);
		expect(calls).toEqual([
			"mosh",
			"undoMosh",
			"reInput",
			"fullscreen",
			"follow",
			"markStart",
			"repeat",
			"prevKey",
			"nextKey",
			"split",
			"compare",
			"zoomIn",
			"zoomIn",
			"zoomOut",
			"zoomOut",
			"frame",
			"play",
			"prevEdit",
			"nextEdit",
			"start",
			"end",
			"shortcuts",
		]);
	});

	test("letters work with Caps Lock on", () => {
		const { calls, press } = setup();
		press("F");
		press("S");
		expect(calls).toEqual(["fullscreen", "split"]);
	});

	test("save and undo answer to Ctrl and Cmd alike", () => {
		const { calls, press } = setup();
		press("s", { ctrl: true });
		press("s", { meta: true, shift: true });
		press("z", { meta: true });
		press("z", { ctrl: true, shift: true });
		press("y", { ctrl: true });
		expect(calls).toEqual(["save", "saveProject", "undo", "redo", "redo"]);
	});

	test("Ctrl+S saves rather than splitting, and stops the browser's save", () => {
		const { calls, press } = setup();
		expect(press("s", { ctrl: true })).toBe(true);
		expect(calls).toEqual(["save"]);
	});

	test("a modifier keeps a letter from firing its bare action", () => {
		const { calls, press } = setup();
		press("f", { shift: true });
		press("c", { alt: true });
		press("d", { ctrl: true });
		press("s", { shift: true });
		press("+", { ctrl: true });
		expect(calls).toEqual([]);
	});

	test("holding a key down doesn't flick play or bake again", () => {
		const { calls, press } = setup();
		press(" ", { repeat: true });
		press("v", { repeat: true });
		expect(calls).toEqual([]);
	});

	test("J and K do nothing where there are no keys to step", () => {
		const { calls, press } = setup(false);
		expect(press("j")).toBe(false);
		expect(calls).toEqual([]);
	});

	test("unbound keys pass through untouched", () => {
		const { calls, press } = setup();
		expect(press("q")).toBe(false);
		expect(press("Tab")).toBe(false);
		expect(calls).toEqual([]);
	});

	test("an open overlay has the keyboard", () => {
		const { calls, press } = setup();
		const release = pushModalKeyboard();
		try {
			press(" ");
			press("z", { ctrl: true });
		} finally {
			release();
		}
		expect(calls).toEqual([]);
	});
});

describe("editor keyboard with focus in a control", () => {
	test("a text field keeps every key, undo and space included", () => {
		const { calls, press } = setup();
		const target = textField();
		press(" ", { target });
		press("z", { ctrl: true, target });
		press("y", { ctrl: true, target });
		press("f", { target });
		expect(calls).toEqual([]);
	});

	test("Ctrl+S still saves from a text field", () => {
		const { calls, press } = setup();
		press("s", { ctrl: true, target: textField() });
		expect(calls).toEqual(["save"]);
	});

	test("a slider or dropdown keeps bare keys but not undo or space", () => {
		for (const target of [slider(), new FakeSelect()]) {
			const { calls, press } = setup();
			press("ArrowRight", { target });
			press("f", { target });
			press("z", { ctrl: true, target });
			press(" ", { target });
			expect(calls).toEqual(["undo", "play"]);
		}
	});
});

describe("the shortcuts modal", () => {
	test("lists every bare key the editor handles", () => {
		const listed = new Set(
			editorShortcutGroups({ sequence: true, text: true, media: true })
				.concat(
					editorShortcutGroups({ sequence: false, text: true, media: true }),
				)
				.flatMap((g) => g.shortcuts.flatMap((r) => r.keys)),
		);
		for (const key of [
			"Space",
			"←",
			"→",
			"V",
			"F",
			"C",
			"D",
			"R",
			"S",
			"J",
			"K",
			"B",
			"\\",
			"↑",
			"↓",
			"Home",
			"End",
			"?",
			"+",
			"-",
		]) {
			expect(listed).toContain(key);
		}
	});
});

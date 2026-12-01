import { afterEach, describe, expect, it } from "bun:test";
import {
	dismissToast,
	getToasts,
	runToastAction,
} from "./components/ui/toast.svelte";
import {
	buildExportActions,
	MAX_SHARE_BYTES,
	notifyExportSaved,
} from "./export-share";

function clearToasts() {
	for (const t of [...getToasts()]) dismissToast(t.id);
}

afterEach(clearToasts);

describe("buildExportActions", () => {
	it("offers Share for any file when the browser supports file sharing", async () => {
		const shared: ShareData[] = [];
		const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "video/mp4" });
		const actions = buildExportActions(blob, "clip.mp4", "mp4", {
			canShare: (d) => !!d.files?.length,
			share: async (d) => {
				shared.push(d);
			},
		});
		expect(actions.map((a) => a.label)).toEqual(["Share"]);
		actions[0].run();
		await Promise.resolve();
		expect(shared).toHaveLength(1);
		expect(shared[0].title).toBeUndefined();
		expect(shared[0].files?.[0].name).toBe("clip.mp4");
		expect(shared[0].files?.[0].type).toBe("video/mp4");
	});

	it("omits Share for files larger than Chromium's 50 MiB limit", () => {
		const oversized = {
			size: MAX_SHARE_BYTES + 1,
			type: "video/mp4",
		} as Blob;
		const actions = buildExportActions(oversized, "huge.mp4", "mp4", {
			canShare: () => true,
			share: async () => {},
		});
		expect(actions).toEqual([]);
	});

	it("stays quiet when the user cancels the OS share sheet", async () => {
		const blob = new Blob([new Uint8Array([1])], { type: "video/mp4" });
		const actions = buildExportActions(blob, "clip.mp4", "mp4", {
			canShare: () => true,
			share: async () => {
				throw new DOMException("cancelled", "AbortError");
			},
		});
		actions[0].run();
		await new Promise((r) => setTimeout(r, 10));
		expect(getToasts()).toHaveLength(0);
	});

	it("offers Copy and Share together for PNGs when both are supported", () => {
		const blob = new Blob([new Uint8Array([1])], { type: "image/png" });
		const actions = buildExportActions(blob, "still.png", "png", {
			canShare: () => true,
			share: async () => {},
			writeClipboard: async () => {},
			hasClipboardItem: true,
		});
		expect(actions.map((a) => a.label)).toEqual(["Copy", "Share"]);
	});

	it("omits Copy for video exports even when clipboard is available", () => {
		const blob = new Blob([new Uint8Array([1])], { type: "video/mp4" });
		const actions = buildExportActions(blob, "clip.mp4", "mp4", {
			writeClipboard: async () => {},
			hasClipboardItem: true,
		});
		expect(actions).toEqual([]);
	});
});

describe("notifyExportSaved", () => {
	it("shows a saved toast with action buttons and fires the picked action", async () => {
		let sharedFile: string | undefined;
		const blob = new Blob([new Uint8Array([1])], { type: "video/mp4" });
		notifyExportSaved(blob, "night-2026-12-01.mp4", "mp4", {
			canShare: () => true,
			share: async (d) => {
				sharedFile = d.files?.[0]?.name;
			},
		});
		const toast = getToasts().at(-1);
		expect(toast?.message).toBe("Saved night-2026-12-01.mp4");
		expect(toast?.type).toBe("success");
		expect(toast?.actions?.map((a) => a.label)).toEqual(["Share"]);

		runToastAction(toast!.id, 0);
		await Promise.resolve();
		expect(sharedFile).toBe("night-2026-12-01.mp4");
	});
});

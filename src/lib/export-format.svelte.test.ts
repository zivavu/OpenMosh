import { describe, expect, it } from "bun:test";
import {
	getExportTransparent,
	setExportFormat,
	setExportTransparent,
} from "./export-format.svelte";

describe("a transparent export", () => {
	it("holds only for WebM, and comes back when WebM does", () => {
		setExportFormat("webm");
		setExportTransparent(true);
		expect(getExportTransparent()).toBe(true);
		setExportFormat("mp4");
		expect(getExportTransparent()).toBe(false);
		setExportFormat("webm");
		expect(getExportTransparent()).toBe(true);
		setExportTransparent(false);
		expect(getExportTransparent()).toBe(false);
	});
});

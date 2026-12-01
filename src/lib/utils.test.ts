import { describe, expect, test } from "bun:test";
import { exportFileName, fileSafe } from "./utils";

const at = new Date(2026, 11, 1, 9, 5);

describe("fileSafe", () => {
	test("keeps letters and digits, dashes the spaces", () => {
		expect(fileSafe("  Żółw / song: v2  ")).toBe("Żółw-song-v2");
	});
});

describe("exportFileName", () => {
	test("names the file after the project and when it was made", () => {
		expect(exportFileName("Night Drive", "mp4", at)).toBe(
			"Night-Drive-2026-12-01-0905.mp4",
		);
	});

	test("drops the source file's own extension", () => {
		expect(exportFileName("beach.MOV", "png", at)).toBe(
			"beach-2026-12-01-0905.png",
		);
	});

	test("falls back to openmosh without a usable name", () => {
		expect(exportFileName(undefined, "mp4", at)).toBe(
			"openmosh-2026-12-01-0905.mp4",
		);
		expect(exportFileName("???", "webm", at)).toBe(
			"openmosh-2026-12-01-0905.webm",
		);
	});
});

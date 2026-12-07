import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
	installFakeLocalStorage,
	type FakeLocalStorage,
} from "../testing/fake-storage";
import {
	demoBackgroundEnabled,
	loadSettings,
	savedLibraryTab,
	updateSettings,
} from "./settings";

let local: FakeLocalStorage;

beforeEach(() => {
	local = installFakeLocalStorage();
});

afterEach(() => {
	local.restore();
});

describe("demoBackgroundEnabled", () => {
	test("starts on outside Firefox without writing storage", () => {
		expect(demoBackgroundEnabled(false)).toBe(true);
		expect(local.store.has("openmosh-settings")).toBe(false);
	});

	test("starts off in Firefox and persists the default in localStorage", () => {
		local.seedJson("openmosh-settings", { moshMin: 3 });

		expect(demoBackgroundEnabled(true)).toBe(false);
		expect(loadSettings()).toEqual({ moshMin: 3, demoBackground: false });
	});

	test("respects an explicit opt-in on Firefox", () => {
		updateSettings({ demoBackground: true });

		expect(demoBackgroundEnabled(true)).toBe(true);
		expect(loadSettings().demoBackground).toBe(true);
	});

	test("respects an explicit opt-out outside Firefox", () => {
		updateSettings({ demoBackground: false });

		expect(demoBackgroundEnabled(false)).toBe(false);
	});
});

describe("savedLibraryTab", () => {
	test("opens on the tab last picked, and on projects before any pick", () => {
		expect(savedLibraryTab()).toBe("projects");
		updateSettings({ libraryTab: "songs" });
		expect(savedLibraryTab()).toBe("songs");
	});

	test("falls back to projects for a value it doesn't know", () => {
		local.seedJson("openmosh-settings", { libraryTab: "albums" });
		expect(savedLibraryTab()).toBe("projects");
	});
});

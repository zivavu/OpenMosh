import { DEFAULT_AUDIO_RESPONSE } from "../audio/auto-range";
import { isFirefox } from "../capabilities";
import type { FreqBand } from "../effects";
import type { MoshStyle } from "./mosh";
import { readJson, writeJson } from "../storage";

const SETTINGS_KEY = "openmosh-settings";

/** The three ways in from the upload screen. */
export type UploadMode = "single" | "sequence" | "slideshow";

/** What Add a project does with a project's song. */
export type ProjectSongChoice = "ask" | "add" | "skip";

export interface EditorSettings {
	/** Which mode the app was last launched in, so it opens on it again. */
	lastMode: UploadMode;
	moshMin: number;
	moshMax: number;
	moshStyle: MoshStyle;
	randomizeOrder: boolean;
	moshAudioLink: boolean;
	moshAudioLinkStrength: number;
	/** Band the links a mosh rolls listen to. */
	moshLinkBand: FreqBand;
	/** 0 = the level snaps to the signal, 1 = it glides. Sets the follower's release. */
	audioSmoothing: number;
	/** Response curve of a linked param: low lifts quiet detail, high keeps only hits. */
	audioPunch: number;
	showFps: boolean;
	/** Whether audio links draw their live spectrum; off saves a canvas per link. */
	showSpectrum: boolean;
	/** Whether selecting a layer in the editor traces its edge on the preview. */
	layerHighlight: boolean;
	outputVolume: number;
	loopAudio: boolean;
	loopVideo: boolean;
	/** How sources that don't match the output aspect are fitted. */
	sourceFit: "stretch" | "contain" | "cover";
	/** Videos over 1080p preview from a smaller copy unless a file says otherwise. */
	previewProxies: boolean;
	/** Live generators preview lighter; export always draws them in full. */
	optimizeGenerators: boolean;
	/** Whether the upload screen's demo keeps moshing behind the UI. */
	demoBackground: boolean;
	projectSong: ProjectSongChoice;
	/** Slider panels show typed number fields instead of tracks. */
	numberInputs: boolean;
	/** Swaps the color tokens for a brighter set, on `html[data-contrast]`. */
	highContrast: boolean;
	/** New and dragged keys land on the song's beat grid. */
	keyGrid: boolean;
	/** The grid's spacing in beats: 4 is a bar, 0.25 a sixteenth. */
	keyGridBeats: number;
	/** The library drawer's tab, as last picked in any mode. */
	libraryTab: LibraryTab;
}

/** What a fresh editor starts from, and what double-clicking a control restores. */
export const DEFAULT_SETTINGS: EditorSettings = {
	lastMode: "single",
	moshMin: 2,
	moshMax: 4,
	moshStyle: "curated",
	randomizeOrder: true,
	moshAudioLink: true,
	moshAudioLinkStrength: 0.8,
	moshLinkBand: "full",
	audioSmoothing: DEFAULT_AUDIO_RESPONSE.smoothing,
	audioPunch: DEFAULT_AUDIO_RESPONSE.punch,
	showFps: false,
	showSpectrum: true,
	layerHighlight: true,
	outputVolume: 1,
	loopAudio: false,
	loopVideo: true,
	// Only bites when source and output aspects differ; "contain" never crops.
	sourceFit: "contain",
	previewProxies: true,
	optimizeGenerators: false,
	demoBackground: true,
	projectSong: "ask",
	numberInputs: false,
	highContrast: false,
	keyGrid: false,
	keyGridBeats: 1,
	libraryTab: "projects",
};

export type LibraryTab = "projects" | "songs";

export function savedLibraryTab(): LibraryTab {
	return loadSettings().libraryTab === "songs" ? "songs" : "projects";
}

export function loadSettings(): Partial<EditorSettings> {
	return readJson<Partial<EditorSettings>>(SETTINGS_KEY, {});
}

/** Whether the upload screen's live demo is on. Read by the demo itself and the
 * wordmark that glitches along with it. Starts off on Firefox and saves that
 * default in localStorage until the user turns it on. */
export function demoBackgroundEnabled(firefox = isFirefox()): boolean {
	const saved = loadSettings().demoBackground;
	if (saved !== undefined) return saved;
	if (firefox) {
		updateSettings({ demoBackground: false });
		return false;
	}
	return DEFAULT_SETTINGS.demoBackground;
}

export function updateSettings(patch: Partial<EditorSettings>) {
	writeJson(SETTINGS_KEY, { ...loadSettings(), ...patch });
}

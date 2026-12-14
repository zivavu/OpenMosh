/** Export settings remembered per project (fps, silent-take length, output size are
 * choices about one piece of work). Keyed like each mode's saved work, prefix apart. */

import { createTrackStore } from "../audio/track-persistence";

/** What Record or Save writes. "webm" is the video choice, MP4 or WebM as the
 * browser allows. */
export type OutputFormat = "png" | "jpg" | "webm";

const OUTPUT_FORMATS: readonly OutputFormat[] = ["png", "jpg", "webm"];

export function isOutputFormat(value: unknown): value is OutputFormat {
	return OUTPUT_FORMATS.includes(value as OutputFormat);
}

export interface RenderSettings {
	format?: OutputFormat;
	fps?: number;
	/** Export length for a take with no clock of its own (no track, no video). */
	duration?: number;
	width?: number;
	height?: number;
}

/** Every file opened in single mode gets an entry, so only the recent ones stay. */
const MAX_PROJECTS = 200;

const store = createTrackStore<RenderSettings>(
	"openmosh-render-settings",
	undefined,
	MAX_PROJECTS,
);

export function loadRenderSettings(
	key: string | null | undefined,
): RenderSettings | null {
	if (!key) return null;
	const raw = store.load(key);
	return raw && typeof raw === "object" ? raw : null;
}

/** Merge a patch into a project's entry: modes write different subsets, so replacing
 * would have each control clearing the others. */
export function saveRenderSettings(
	key: string | null | undefined,
	patch: RenderSettings,
): void {
	if (!key) return;
	store.save(key, { ...(loadRenderSettings(key) ?? {}), ...patch });
}

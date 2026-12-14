/** Project file extensions and filename matching, kept separate from the full manifest
 * validator so routes that only check dropped file names don't pull timeline schemas. */

import type { SessionMode } from "../editor/sequence-media-store";

export type ProjectFileMode = "sequence" | SessionMode;

/** Each mode's files have their own extension, so a picker shows only the ones that
 * open there. Editor files kept the original one. */
export const PROJECT_EXTENSIONS: Record<ProjectFileMode, string> = {
	sequence: ".openmosh",
	single: ".openmosh-single",
	slideshow: ".openmosh-slideshow",
};

/** The mode a file's name says it belongs to; null when it isn't a project file. */
export function projectFileModeOf(name: string): ProjectFileMode | null {
	const lower = name.toLowerCase();
	const found = Object.entries(PROJECT_EXTENSIONS).find(([, ext]) =>
		lower.endsWith(ext),
	);
	return found ? (found[0] as ProjectFileMode) : null;
}

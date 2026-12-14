/** Deferred deletion for saved projects: hides the row right away and runs the
 * real storage delete once the Undo toast closes, or when storage needs to be read. */

import {
	dismissToast,
	showToast,
	UNDO_TOAST_MS,
} from "../components/ui/toast.svelte";
import type { ProjectMode } from "./storage-inventory";

interface PendingEntry {
	toastId: number;
	run: () => Promise<void>;
	onCommitted?: () => void;
}

let hidden = $state(new Set<string>());
const queued = new Map<string, PendingEntry>();
const inFlight = new Set<Promise<void>>();

const entryId = (mode: ProjectMode, key: string) => `${mode}:${key}`;

function addHidden(id: string) {
	const next = new Set(hidden);
	next.add(id);
	hidden = next;
}

function removeHidden(id: string) {
	if (!hidden.has(id)) return;
	const next = new Set(hidden);
	next.delete(id);
	hidden = next;
}

function commit(id: string): Promise<void> {
	const entry = queued.get(id);
	if (!entry) return Promise.resolve();
	queued.delete(id);

	const task = (async () => {
		try {
			await entry.run();
			entry.onCommitted?.();
		} catch (e) {
			console.error(e);
			showToast("Couldn't delete that — storage refused the write", "error");
		}
	})().finally(() => {
		removeHidden(id);
		inFlight.delete(task);
	});
	inFlight.add(task);
	return task;
}

export function isPendingDelete(mode: ProjectMode, key: string): boolean {
	return hidden.has(entryId(mode, key));
}

export function queueRecentDelete(
	mode: ProjectMode,
	key: string,
	name: string,
	options?: {
		onCommitted?: () => void;
		run?: () => Promise<void>;
		duration?: number;
	},
) {
	const id = entryId(mode, key);
	if (hidden.has(id)) return;
	addHidden(id);

	const toastId = showToast(
		`Deleted "${name}"`,
		"info",
		options?.duration ?? UNDO_TOAST_MS,
		{
			label: "Undo",
			run: () => {
				queued.delete(id);
				removeHidden(id);
			},
		},
		() => {
			void commit(id);
		},
	);

	queued.set(id, {
		toastId,
		run:
			options?.run ??
			(async () => {
				const { deleteRecentEdit } = await import("./storage-inventory");
				await deleteRecentEdit(mode, key);
			}),
		onCommitted: options?.onCommitted,
	});
}

/** Commit every queued delete now and wait for all deletes to settle. */
export async function flushPendingDeletes(): Promise<void> {
	for (const entry of [...queued.values()]) {
		dismissToast(entry.toastId);
	}
	await Promise.all([...inFlight]);
}

if (typeof window !== "undefined") {
	window.addEventListener("pagehide", () => {
		void flushPendingDeletes();
	});
}

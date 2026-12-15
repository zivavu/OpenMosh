import { loadInitialEffects, type EffectInstance } from "../effects";
import { plainCopy } from "../plain-copy.svelte";
import { NO_EDIT, nextEditSeq } from "./edit-clock";

export function createEffectHistory(
	initial: EffectInstance[] = loadInitialEffects(),
) {
	let history = $state.raw<EffectInstance[][]>([plainCopy(initial)]);
	// Edit-clock stamp per entry; see createSnapshotHistory for the same
	// bookkeeping and why Ctrl+Z needs it.
	let seqs = $state.raw<number[]>([NO_EDIT]);
	let historyIndex = $state(0);
	const canUndo = $derived(historyIndex > 0);
	const canRedo = $derived(historyIndex < history.length - 1);

	function push(effects: EffectInstance[]) {
		const nextHistory = history.slice(0, historyIndex + 1);
		nextHistory.push(plainCopy(effects));
		history = nextHistory;
		const nextSeqs = seqs.slice(0, historyIndex + 1);
		nextSeqs.push(nextEditSeq());
		seqs = nextSeqs;
		historyIndex = history.length - 1;
	}

	function undo(): EffectInstance[] | null {
		if (!canUndo) return null;
		// The entry left behind is now the newest thing to redo.
		const nextSeqs = seqs.slice();
		nextSeqs[historyIndex] = nextEditSeq();
		seqs = nextSeqs;
		historyIndex--;
		return plainCopy(history[historyIndex]);
	}

	function redo(): EffectInstance[] | null {
		if (!canRedo) return null;
		historyIndex++;
		const nextSeqs = seqs.slice();
		nextSeqs[historyIndex] = nextEditSeq();
		seqs = nextSeqs;
		return plainCopy(history[historyIndex]);
	}

	/** Overwrite the current entry in place, keeping its spot on the edit clock. */
	function replace(effects: EffectInstance[]) {
		const nextHistory = history.slice();
		nextHistory[historyIndex] = plainCopy(effects);
		history = nextHistory;
	}

	function reset(effects: EffectInstance[]) {
		history = [plainCopy(effects)];
		seqs = [NO_EDIT];
		historyIndex = 0;
	}

	return {
		get history() {
			return history;
		},
		get historyIndex() {
			return historyIndex;
		},
		get canUndo() {
			return canUndo;
		},
		get canRedo() {
			return canRedo;
		},
		get undoSeq() {
			return canUndo ? seqs[historyIndex] : NO_EDIT;
		},
		get redoSeq() {
			return canRedo ? seqs[historyIndex + 1] : NO_EDIT;
		},
		push,
		undo,
		redo,
		replace,
		reset,
	};
}

/** Build something whose constructor runs `$effect`, which needs a root to run in. */
export function inEffectRoot<T>(make: () => T): {
	value: T;
	dispose: () => void;
} {
	let value!: T;
	const dispose = $effect.root(() => {
		value = make();
	});
	return { value, dispose };
}

/** The client runtime's: a test's own import of "svelte" gets the server build. */
export { flushSync } from "svelte";

/** Run `read` in an effect, again on each change it read. Returns the stop function. */
export function watchEffect(read: () => void): () => void {
	return $effect.root(() => {
		$effect(read);
	});
}

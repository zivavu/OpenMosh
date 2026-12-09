/** Subscribe an `$effect` to every nested plain-object and array property of a
 * `$state` tree without cloning it via `$state.snapshot()`. */
export function touchDeep(value: unknown): void {
	if (!value || typeof value !== "object") return;
	if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i++) touchDeep(value[i]);
		return;
	}
	const proto = Object.getPrototypeOf(value);
	if (proto !== Object.prototype && proto !== null) return;
	const obj = value as Record<string, unknown>;
	for (const key in obj) touchDeep(obj[key]);
}

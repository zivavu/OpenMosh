/** Where ↑ and ↓ take the start marker: the nearest edit point either side of it. */

/** Closer than this counts as being on the point already. */
const ON_POINT = 1e-3;

export function nextEditPoint(
	points: readonly number[],
	from: number,
	direction: -1 | 1,
): number | null {
	let best: number | null = null;
	for (const p of points) {
		if (direction > 0 ? p > from + ON_POINT : p < from - ON_POINT) {
			if (best === null || (direction > 0 ? p < best : p > best)) best = p;
		}
	}
	return best;
}

/** Holds the editor's body hidden while what sizes it (timeline, song, media) is still
 * loading, then lets go for good. Capped, so a load that never ends can't keep it hidden.
 * Construct during component init. */
export class LayoutSettle {
	settled = $state(false);

	constructor(pending: () => boolean, capMs = 4000) {
		$effect(() => {
			const timer = setTimeout(() => (this.settled = true), capMs);
			return () => clearTimeout(timer);
		});
		$effect(() => {
			if (!this.settled && !pending()) this.settled = true;
		});
	}
}

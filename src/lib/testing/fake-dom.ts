/** Just enough DOM for focus checks (`instanceof HTMLElement`, `closest`): Bun has
 * none. Install it around the tests that need it, then remove it. */

export class FakeElement {
	constructor(readonly tag: string) {}
	closest() {
		return ["input", "textarea", "select"].includes(this.tag) ? this : null;
	}
}

export class FakeInput extends FakeElement {
	constructor(readonly type: string) {
		super("input");
	}
}

export class FakeSelect extends FakeElement {
	constructor() {
		super("select");
	}
}

const FAKES = {
	HTMLElement: FakeElement,
	HTMLInputElement: FakeInput,
	HTMLSelectElement: FakeSelect,
};

/** Returns the removal. */
export function installFakeDom(): () => void {
	const global = globalThis as Record<string, unknown>;
	Object.assign(global, FAKES);
	return () => {
		for (const name of Object.keys(FAKES)) delete global[name];
	};
}

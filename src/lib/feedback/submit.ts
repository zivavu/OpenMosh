import { getFeedbackChain } from "../components/ui/feedback.svelte";
import type { EffectInstance } from "../effects/types";

/** Web3Forms endpoint, a static-site form relay that emails submissions on. */
const ACCESS_KEY = "0cb8b3a2-3288-492e-b71f-65b36a0977dd";
const ENDPOINT = "https://api.web3forms.com/submit";

export type FeedbackKind = "bug" | "idea" | "other";

export interface FeedbackPayload {
	kind: FeedbackKind;
	message: string;
	/** Optional; only so a reply is possible. */
	email: string;
	/** Honeypot: bots fill every field they find, people never see this one. */
	botcheck: string;
	/** Reported instead of the live chain, which a crash has already cleared. */
	chain?: EffectInstance[] | null;
}

const KIND_LABELS: Record<FeedbackKind, string> = {
	bug: "Bug",
	idea: "Idea",
	other: "Feedback",
};

/** The chain as it stood, stripped to what reproduces it: no ids, no UI state. */
function describeChain(given?: EffectInstance[] | null): string {
	const effects = given ?? getFeedbackChain();
	if (!effects) return "Chain: none (upload screen)";
	const on = effects.filter((e) => e.enabled);
	if (on.length === 0) return "Chain: no effects enabled";
	const chain = on.map((e) => ({
		defId: e.defId,
		// A painted mask is a data URL; its presence is the useful part.
		values: Object.fromEntries(
			Object.entries(e.values).map(([k, v]) => [
				k,
				typeof v === "string" && v.startsWith("data:") ? "[painted]" : v,
			]),
		),
		...(e.volumeLinks &&
			Object.keys(e.volumeLinks).length > 0 && {
				volumeLinks: { ...e.volumeLinks },
			}),
		...(e.cycleLinks &&
			Object.keys(e.cycleLinks).length > 0 && {
				cycleLinks: { ...e.cycleLinks },
			}),
	}));
	return `Chain (${on.length} enabled):
${JSON.stringify(chain)}`;
}

/** Where the reporter was and what they were running: the context that otherwise
 * takes three round trips to get out of a bug report. */
function collectContext(): string {
	// The project id in an editor link means nothing off this browser.
	const view = window.location.hash.split("/")[0] || "#";
	return [
		`View: ${view}`,
		`Screen: ${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}x`,
		`UA: ${navigator.userAgent}`,
	].join("\n");
}

/** Posts to Web3Forms. Resolves on success, throws with a readable reason. */
export async function submitFeedback(payload: FeedbackPayload): Promise<void> {
	if (payload.botcheck) return; // silently drop bots

	const body = {
		access_key: ACCESS_KEY,
		subject: `OpenMosh — ${KIND_LABELS[payload.kind]}`,
		from_name: "OpenMosh",
		kind: KIND_LABELS[payload.kind],
		email: payload.email || undefined,
		message: `${payload.message}\n\n---\n${collectContext()}\n${describeChain(payload.chain)}`,
	};

	let res: Response;
	try {
		res = await fetch(ENDPOINT, {
			method: "POST",
			headers: {
				"Content-Type": "application/json",
				Accept: "application/json",
			},
			body: JSON.stringify(body),
		});
	} catch {
		throw new Error("Couldn't reach the server — check your connection.");
	}

	const data = (await res.json().catch(() => null)) as {
		success?: boolean;
		message?: string;
	} | null;
	if (!res.ok || !data?.success) {
		throw new Error(data?.message || "Something went wrong sending that.");
	}
}

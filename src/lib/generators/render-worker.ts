import { renderPng, renderSpec } from "./render";
import type { GeneratedSpec } from "./types";

export interface RenderRequest {
	id: number;
	spec: GeneratedSpec;
	width: number;
	height: number;
	/** Present for throwaway re-renders (e.g. size-sync); absent embeds the spec in PNG. */
	type?: "image/png" | "image/jpeg";
}

export type RenderResponse =
	{ id: number; blob: Blob } | { id: number; error: string };

const post = (msg: RenderResponse) =>
	(self as unknown as Worker).postMessage(msg);

self.onmessage = async (e: MessageEvent<RenderRequest>) => {
	const { id, spec, width, height, type } = e.data;
	try {
		const blob = type
			? await renderSpec(spec, width, height, type)
			: await renderPng(spec, width, height);
		post({ id, blob });
	} catch (err) {
		post({ id, error: String(err) });
	}
};

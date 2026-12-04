import { renderPng } from "./render";
import type { GeneratedSpec } from "./types";

export interface RenderRequest {
	id: number;
	spec: GeneratedSpec;
	width: number;
	height: number;
}

export type RenderResponse =
	{ id: number; blob: Blob } | { id: number; error: string };

const post = (msg: RenderResponse) =>
	(self as unknown as Worker).postMessage(msg);

self.onmessage = async (e: MessageEvent<RenderRequest>) => {
	const { id, spec, width, height } = e.data;
	try {
		post({ id, blob: await renderPng(spec, width, height) });
	} catch (err) {
		post({ id, error: String(err) });
	}
};

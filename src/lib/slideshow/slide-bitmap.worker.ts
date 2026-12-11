import { decodeFitted } from "./fit-bitmap";

export interface SlideBitmapRequest {
	id: number;
	blob: Blob;
	cap: number;
}

export type SlideBitmapResponse =
	{ id: number; bitmap: ImageBitmap } | { id: number; error: string };

const scope = self as unknown as Worker;

scope.onmessage = async (e: MessageEvent<SlideBitmapRequest>) => {
	const { id, blob, cap } = e.data;
	try {
		const bitmap = await decodeFitted(blob, cap);
		scope.postMessage({ id, bitmap } satisfies SlideBitmapResponse, [bitmap]);
	} catch (err) {
		scope.postMessage({ id, error: String(err) } satisfies SlideBitmapResponse);
	}
};

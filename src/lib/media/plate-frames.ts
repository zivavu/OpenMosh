import { openPlayableVideo } from "../video/decode";
import { uprightFrame } from "../video/upright";
import { plateTimes } from "./still-plate";

/** The frames a plate is built from, each drawn down to `w`×`h` RGBA. A short clip
 * gives fewer: samples landing on a frame already taken are skipped. */
export async function readPlateFrames(
	file: File,
	w: number,
	h: number,
	signal?: AbortSignal,
	onProgress?: (done: number) => void,
): Promise<Uint8ClampedArray[]> {
	const opened = await openPlayableVideo(file);
	if (!opened) throw new Error("Could not decode this video.");
	const canvas = new OffscreenCanvas(w, h);
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) throw new Error("No 2D canvas.");
	ctx.imageSmoothingQuality = "high";
	const frames: Uint8ClampedArray[] = [];
	try {
		const start = await opened.track.getFirstTimestamp();
		const times = plateTimes(start, opened.duration - start);
		let last: number | null = null;
		let seen = 0;
		for await (const sample of opened.sink.samplesAtTimestamps(times)) {
			seen++;
			onProgress?.(seen / times.length);
			if (signal?.aborted) {
				sample?.close();
				throw signal.reason;
			}
			if (!sample) continue;
			if (sample.timestamp === last) {
				sample.close();
				continue;
			}
			last = sample.timestamp;
			const frame = await uprightFrame(sample);
			ctx.clearRect(0, 0, w, h);
			ctx.drawImage(frame, 0, 0, w, h);
			frame.close();
			frames.push(ctx.getImageData(0, 0, w, h).data);
		}
	} finally {
		opened.input.dispose();
	}
	return frames;
}

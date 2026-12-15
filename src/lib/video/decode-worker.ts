/// <reference lib="webworker" />
/** Demux + decode for one or more video streams, off the main thread. Demuxing
 * awaits at every step, so on the main thread it starves the decoder feeding it. */
// Statically imported: a dynamic import would split the worker bundle Vite can't emit.
import {
	BlobSource,
	Input,
	MATROSKA,
	MP4,
	MPEG_TS,
	QTFF,
	VideoSampleSink,
	WEBM,
} from "mediabunny";

const VIDEO_FORMATS = [MP4, QTFF, MATROSKA, WEBM, MPEG_TS];
import { decoderOptions } from "./decoder-options";
import { uprightFrame } from "./upright";

export type DecodeWorkerRequest =
	| { type: "open"; id: number; file: File; depth: number }
	| {
			type: "start";
			id: number;
			gen: number;
			startTime: number;
			endTime?: number;
	  }
	| { type: "credit"; id: number; gen: number; n: number }
	| { type: "close"; id: number };

export type DecodeWorkerResponse =
	| {
			type: "opened";
			id: number;
			duration: number;
			width: number;
			height: number;
	  }
	| { type: "unsupported"; id: number }
	| { type: "frame"; id: number; gen: number; frame: VideoFrame }
	| { type: "done"; id: number; gen: number };

interface Stream {
	input: Input;
	sink: VideoSampleSink;
	/** Frames the consumer will hold; the pump may not run further ahead. */
	depth: number;
	/** Bumped by every start/close, retiring the pump that was running. */
	gen: number;
	/** Frames the consumer has room for right now. */
	credit: number;
	/** Resolver for a pump parked on zero credit; null when it isn't parked. */
	wake: (() => void) | null;
	/** Active sample iterator, returned on restart/close so its VideoDecoder closes immediately. */
	iter: AsyncGenerator<unknown, void, unknown> | null;
}

const streams = new Map<number, Stream>();
/** Ids closed while their open was still in flight. */
const abandoned = new Set<number>();

function post(msg: DecodeWorkerResponse, transfer?: Transferable[]) {
	(self as unknown as Worker).postMessage(msg, transfer ?? []);
}

function wake(stream: Stream) {
	const resume = stream.wake;
	if (!resume) return;
	stream.wake = null;
	resume();
}

function stopIter(stream: Stream) {
	const iter = stream.iter;
	if (!iter) return;
	stream.iter = null;
	void iter.return().catch(() => {});
}

self.onmessage = (e: MessageEvent<DecodeWorkerRequest>) => {
	const msg = e.data;
	if (msg.type === "open") {
		void open(msg.id, msg.file, msg.depth);
		return;
	}
	const stream = streams.get(msg.id);
	if (!stream) {
		if (msg.type === "close") abandoned.add(msg.id);
		return;
	}
	switch (msg.type) {
		case "start":
			stream.gen = msg.gen;
			stream.credit = stream.depth;
			stopIter(stream);
			wake(stream);
			void pump(msg.id, stream, msg.gen, msg.startTime, msg.endTime);
			break;
		case "credit":
			// A credit from before the last restart is for dropped frames; ignore it.
			if (stream.gen !== msg.gen) break;
			stream.credit += msg.n;
			wake(stream);
			break;
		case "close":
			streams.delete(msg.id);
			stream.gen++;
			stopIter(stream);
			wake(stream);
			stream.input.dispose();
			break;
	}
};

async function open(id: number, file: File, depth: number) {
	try {
		const input = new Input({
			source: new BlobSource(file),
			formats: VIDEO_FORMATS,
		});
		const track = await input.getPrimaryVideoTrack();
		const duration = track ? await track.computeDuration() : 0;
		if (
			!track ||
			!(await track.canDecode()) ||
			!Number.isFinite(duration) ||
			duration <= 0 ||
			track.displayWidth <= 0 ||
			track.displayHeight <= 0 ||
			abandoned.delete(id)
		) {
			input.dispose();
			post({ type: "unsupported", id });
			return;
		}
		streams.set(id, {
			input,
			sink: new VideoSampleSink(track, decoderOptions(track)),
			depth,
			gen: 0,
			credit: 0,
			wake: null,
			iter: null,
		});
		post({
			type: "opened",
			id,
			duration,
			width: track.displayWidth,
			height: track.displayHeight,
		});
	} catch {
		post({ type: "unsupported", id });
	}
}

/** Decode from `startTime` into the consumer's queue, parking when it has no
 * room. Frames are transferred, not copied; the consumer owns each one. */
async function pump(
	id: number,
	stream: Stream,
	gen: number,
	startTime: number,
	endTime?: number,
) {
	const iter = stream.sink.samples(startTime, endTime);
	stream.iter = iter;
	try {
		for await (const sample of iter) {
			while (stream.gen === gen && stream.credit <= 0) {
				await new Promise<void>((resolve) => (stream.wake = resolve));
			}
			if (stream.gen !== gen) {
				sample.close();
				return;
			}
			const frame = await uprightFrame(sample);
			if (stream.gen !== gen) {
				frame.close();
				return;
			}
			stream.credit--;
			post({ type: "frame", id, gen, frame }, [frame]);
		}
		if (stream.gen === gen) post({ type: "done", id, gen });
	} catch {
		// Decode failure mid-stream, or the input disposed under us.
		if (stream.gen === gen) post({ type: "done", id, gen });
	} finally {
		if (stream.iter === iter) stream.iter = null;
	}
}

import type {
	EncodeWorkerRequest,
	EncodeWorkerResponse,
} from "./encode-worker";

export interface PoolPacket {
	data: Uint8Array;
	type: "key" | "delta";
	/** Seconds. */
	timestamp: number;
	/** Seconds. */
	duration: number;
	decoderConfig: VideoDecoderConfig | null;
}

export interface EncoderPoolOptions {
	config: VideoEncoderConfig;
	workerCount: number;
	/** Frames per chunk; each chunk is a forced keyframe encoded wholly by one worker. */
	chunkSize: number;
	/** Called once per frame, strictly in frame order. */
	onPacket: (packet: PoolPacket) => void;
}

/** Farms software video encoding out to N worker threads; packets reorder to frame order. */
export class EncoderPool {
	private workers: Worker[] = [];
	private pending = new Map<number, PoolPacket>();
	/** Frames the encoders skipped: emission steps over them. */
	private dropped = new Set<number>();
	private nextEmitIndex = 0;
	private inFlight = 0;
	private readonly maxInFlight: number;
	private readonly maxPending: number;
	private slotWaiters: (() => void)[] = [];
	private failure: Error | null = null;
	private failureWaiters = new Set<(err: Error) => void>();
	private flushedCount = 0;
	private flushWaiter: (() => void) | null = null;

	static isSupported(): boolean {
		return (
			typeof Worker !== "undefined" &&
			typeof VideoFrame !== "undefined" &&
			typeof VideoEncoder !== "undefined"
		);
	}

	constructor(private opts: EncoderPoolOptions) {
		// One chunk per worker in flight keeps every worker fed; compressed packets
		// waiting to reorder are tiny compared to raw VideoFrames, so they get a wider cap.
		this.maxInFlight = opts.chunkSize * opts.workerCount;
		this.maxPending = this.maxInFlight * 4;
	}

	/** Spawns and configures the workers. Throws if any worker rejects the config. */
	async init(): Promise<void> {
		const readies: Promise<void>[] = [];
		for (let i = 0; i < this.opts.workerCount; i++) {
			const worker = new Worker(
				new URL("./encode-worker.ts", import.meta.url),
				{ type: "module" },
			);
			this.workers.push(worker);
			readies.push(
				new Promise<void>((resolve, reject) => {
					const onReady = (e: MessageEvent<EncodeWorkerResponse>) => {
						if (e.data.type === "ready") {
							worker.removeEventListener("message", onReady);
							worker.addEventListener("message", (ev) =>
								this.handleMessage(ev.data as EncodeWorkerResponse),
							);
							resolve();
						} else if (e.data.type === "error") {
							reject(new Error(e.data.message));
						}
					};
					worker.addEventListener("message", onReady);
					// A worker dying later fails the pool, or a frame waiting on it hangs.
					worker.addEventListener("error", (e) => {
						const err = new Error(e.message || "Encode worker failed");
						reject(err);
						this.fail(err);
					});
				}),
			);
			this.post(worker, { type: "init", config: this.opts.config });
		}
		try {
			await Promise.all(readies);
		} catch (err) {
			this.dispose();
			throw err;
		}
	}

	/** Captures the canvas and queues it for encoding. Awaits a free slot. */
	async submit(
		canvas: HTMLCanvasElement,
		frameIndex: number,
		timestampS: number,
		durationS: number,
	): Promise<void> {
		this.throwIfFailed();
		while (
			this.inFlight >= this.maxInFlight ||
			this.pending.size >= this.maxPending
		) {
			await this.waitUnlessFailed((resolve) => this.slotWaiters.push(resolve));
			this.throwIfFailed();
		}
		this.inFlight++;
		const frame = new VideoFrame(canvas, {
			timestamp: Math.round(timestampS * 1e6),
			duration: Math.round(durationS * 1e6),
		});
		const chunkIndex = Math.floor(frameIndex / this.opts.chunkSize);
		const worker = this.workers[chunkIndex % this.workers.length]!;
		this.post(
			worker,
			{
				type: "encode",
				frame,
				frameIndex,
				keyFrame: frameIndex % this.opts.chunkSize === 0,
			},
			[frame],
		);
	}

	/** Flushes all workers and waits until every packet has been emitted in order. */
	async flush(): Promise<void> {
		this.throwIfFailed();
		await this.waitUnlessFailed((resolve) => {
			this.flushWaiter = resolve;
			for (const worker of this.workers) this.post(worker, { type: "flush" });
		});
		this.throwIfFailed();
		if (this.pending.size > 0 || this.inFlight > 0) {
			throw new Error(
				`Encode pool finished with ${this.inFlight} frames unaccounted for`,
			);
		}
	}

	/** Stop: whatever is waiting on a slot or the flush rejects with `reason`. */
	abort(reason: Error): void {
		this.fail(reason);
	}

	dispose(): void {
		for (const worker of this.workers) worker.terminate();
		this.workers = [];
		this.pending.clear();
		this.dropped.clear();
	}

	private post(
		worker: Worker,
		msg: EncodeWorkerRequest,
		transfer?: Transferable[],
	) {
		worker.postMessage(msg, transfer ?? []);
	}

	private handleMessage(msg: EncodeWorkerResponse) {
		if (msg.type === "packet" || msg.type === "dropped") {
			this.inFlight--;
			if (msg.type === "packet") {
				this.pending.set(msg.frameIndex, {
					data: new Uint8Array(msg.data),
					type: msg.packetType,
					timestamp: msg.timestamp / 1e6,
					duration: msg.duration / 1e6,
					decoderConfig: msg.decoderConfig,
				});
			} else {
				this.dropped.add(msg.frameIndex);
			}
			this.emitInOrder();
			this.wakeSlotWaiters();
			this.checkFlushed();
		} else if (msg.type === "flushed") {
			this.flushedCount++;
			this.checkFlushed();
		} else if (msg.type === "error") {
			this.fail(new Error(msg.message));
		}
	}

	private emitInOrder() {
		for (;;) {
			const index = this.nextEmitIndex;
			if (this.dropped.delete(index)) {
				this.nextEmitIndex++;
				continue;
			}
			const packet = this.pending.get(index);
			if (!packet) return;
			this.pending.delete(index);
			this.nextEmitIndex++;
			this.opts.onPacket(packet);
		}
	}

	private wakeSlotWaiters() {
		while (
			this.slotWaiters.length > 0 &&
			this.inFlight < this.maxInFlight &&
			this.pending.size < this.maxPending
		) {
			this.slotWaiters.shift()?.();
		}
	}

	private checkFlushed() {
		if (
			this.flushWaiter &&
			this.flushedCount === this.workers.length &&
			this.inFlight === 0
		) {
			this.flushWaiter();
			this.flushWaiter = null;
		}
	}

	/** Wait for `register`'s callback, or reject when the pool fails first. A settled
	 * wait leaves the failure list, which would otherwise grow by a frame each time. */
	private waitUnlessFailed(register: (resolve: () => void) => void) {
		return new Promise<void>((resolve, reject) => {
			this.failureWaiters.add(reject);
			register(() => {
				this.failureWaiters.delete(reject);
				resolve();
			});
		});
	}

	private fail(err: Error) {
		if (this.failure) return;
		this.failure = err;
		for (const reject of this.failureWaiters) reject(err);
		this.failureWaiters.clear();
		this.slotWaiters = [];
	}

	private throwIfFailed() {
		if (this.failure) throw this.failure;
	}
}

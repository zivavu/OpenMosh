/** Post-export toast offering OS-native Share and image Clipboard copy where the browser supports them. */

import {
	showToast,
	type ToastAction,
	UNDO_TOAST_MS,
} from "./components/ui/toast.svelte";

/** Chromium rejects Web Share files above 50 MiB even though canShare() returns true. */
export const MAX_SHARE_BYTES = 50 * 1024 * 1024;

export interface ExportShareEnv {
	share?: (data: ShareData) => Promise<void>;
	canShare?: (data: ShareData) => boolean;
	writeClipboard?: (items: ClipboardItem[]) => Promise<void>;
	hasClipboardItem?: boolean;
	toPng?: (blob: Blob) => Promise<Blob>;
}

function defaultEnv(): ExportShareEnv {
	const nav = typeof navigator !== "undefined" ? navigator : undefined;
	return {
		share: nav?.share ? (data) => nav.share(data) : undefined,
		canShare: nav?.canShare ? (data) => nav.canShare(data) : undefined,
		writeClipboard: nav?.clipboard?.write
			? (items) => nav.clipboard.write(items)
			: undefined,
		hasClipboardItem: typeof ClipboardItem !== "undefined",
	};
}

function mimeForExt(ext: string): string {
	switch (ext.toLowerCase()) {
		case "mp4":
			return "video/mp4";
		case "webm":
			return "video/webm";
		case "png":
			return "image/png";
		case "jpg":
		case "jpeg":
			return "image/jpeg";
		default:
			return "application/octet-stream";
	}
}

async function blobToPng(blob: Blob): Promise<Blob> {
	if (blob.type === "image/png") return blob;
	const bmp = await createImageBitmap(blob);
	try {
		const canvas = document.createElement("canvas");
		canvas.width = bmp.width;
		canvas.height = bmp.height;
		const ctx = canvas.getContext("2d");
		if (!ctx) throw new Error("2D context unavailable");
		ctx.drawImage(bmp, 0, 0);
		const png = await new Promise<Blob | null>((resolve) =>
			canvas.toBlob(resolve, "image/png"),
		);
		if (!png) throw new Error("PNG encode failed");
		return png;
	} finally {
		bmp.close();
	}
}

function canShareFile(file: File, env: ExportShareEnv): boolean {
	if (!env.share || !env.canShare) return false;
	if (file.size > MAX_SHARE_BYTES) return false;
	try {
		return env.canShare({ files: [file] });
	} catch {
		return false;
	}
}

function canCopyImage(blob: Blob, env: ExportShareEnv): boolean {
	return (
		(blob.type === "image/png" || blob.type === "image/jpeg") &&
		!!env.writeClipboard &&
		!!env.hasClipboardItem
	);
}

export function buildExportActions(
	blob: Blob,
	name: string,
	ext: string,
	env: ExportShareEnv = defaultEnv(),
): ToastAction[] {
	const actions: ToastAction[] = [];

	if (canCopyImage(blob, env)) {
		actions.push({
			label: "Copy",
			run: () => {
				const convert = env.toPng ?? blobToPng;
				// Passing the Promise directly to ClipboardItem keeps the click's user gesture alive on Safari.
				const png = blob.type === "image/png" ? blob : convert(blob);
				const item = new ClipboardItem({ "image/png": png });
				void env.writeClipboard!([item])
					.then(() => showToast("Copied to clipboard", "success", 2500))
					.catch(() => showToast("Couldn't copy image", "error"));
			},
		});
	}

	if (blob.size <= MAX_SHARE_BYTES) {
		const file = new File([blob], name, {
			type: blob.type || mimeForExt(ext),
		});
		if (canShareFile(file, env)) {
			actions.push({
				label: "Share",
				run: () => {
					void env.share!({ files: [file] }).catch((err) => {
						if ((err as { name?: string })?.name !== "AbortError") {
							showToast("Couldn't share that file", "error");
						}
					});
				},
			});
		}
	}

	return actions;
}

/** Show a saved-file toast, adding Copy / Share buttons when the browser supports them. */
export function notifyExportSaved(
	blob: Blob,
	name: string,
	ext: string,
	env?: ExportShareEnv,
) {
	const actions = buildExportActions(blob, name, ext, env);
	showToast(
		`Saved ${name}`,
		"success",
		actions.length > 0 ? UNDO_TOAST_MS : 4000,
		actions.length > 0 ? actions : undefined,
	);
}

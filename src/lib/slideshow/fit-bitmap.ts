/** Decode an image no larger than `cap` on its longer side. */
export async function decodeFitted(
	blob: Blob,
	cap: number,
): Promise<ImageBitmap> {
	const full = await createImageBitmap(blob);
	const scale = Math.min(1, cap / Math.max(full.width, full.height));
	if (scale >= 1) return full;
	try {
		return await createImageBitmap(full, {
			resizeWidth: Math.max(1, Math.round(full.width * scale)),
			resizeHeight: Math.max(1, Math.round(full.height * scale)),
			resizeQuality: "high",
		});
	} finally {
		full.close();
	}
}

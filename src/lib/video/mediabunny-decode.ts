/** Narrow static-import facade over mediabunny's demux/decode APIs so dynamic
 * callers tree-shake unused formats (like HLS) and muxers out of the chunk. */

import {
	ADTS,
	AudioBufferSink,
	BlobSource,
	FLAC,
	Input,
	MATROSKA,
	MP3,
	MP4,
	MPEG_TS,
	OGG,
	QTFF,
	VideoSampleSink,
	WAVE,
	WEBM,
} from "mediabunny";

export { AudioBufferSink, BlobSource, Input, VideoSampleSink };

/** Local video containers supported by WebCodecs decode paths. */
export const VIDEO_FORMATS = [MP4, QTFF, MATROSKA, WEBM, MPEG_TS];

/** Local video and audio containers supported by audio extraction paths. */
export const MEDIA_FORMATS = [
	MP4,
	QTFF,
	MATROSKA,
	WEBM,
	MPEG_TS,
	MP3,
	WAVE,
	OGG,
	FLAC,
	ADTS,
];

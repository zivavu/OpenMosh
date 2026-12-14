/** Narrow static-import facade over mediabunny's encode/mux APIs so dynamic
 * callers tree-shake demuxers and Conversion out of the export chunk. */

export {
	AudioBufferSource,
	BufferTarget,
	CanvasSource,
	EncodedPacket,
	EncodedVideoPacketSource,
	MediaStreamVideoTrackSource,
	Mp4OutputFormat,
	Output,
	QUALITY_VERY_HIGH,
	StreamTarget,
	WebMOutputFormat,
	canEncodeVideo,
	getFirstEncodableAudioCodec,
	getFirstEncodableVideoCodec,
} from "mediabunny";

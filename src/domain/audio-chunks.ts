import { MAX_INLINE_LECTURE_BYTES } from "./lecture-analysis";

/** Produce standalone mono PCM WAV files. Each contains its own header. */
export function encodeWavChunks(channels: readonly Float32Array[], sampleRate: number, maxBytes = MAX_INLINE_LECTURE_BYTES): Uint8Array[] {
  if (!Number.isInteger(sampleRate) || sampleRate < 8000 || sampleRate > 192000 || !Number.isSafeInteger(maxBytes) || maxBytes < 46 || maxBytes > MAX_INLINE_LECTURE_BYTES) throw new Error("Invalid audio format");
  if (!channels.length || channels.length > 2 || !channels[0].length || channels.some(c => c.length !== channels[0].length)) throw new Error("Invalid audio channels");
  const framesPerChunk = Math.floor((maxBytes - 44) / 2);
  const chunks: Uint8Array[] = [];
  for (let start = 0; start < channels[0].length; start += framesPerChunk) {
    const frames = Math.min(framesPerChunk, channels[0].length - start);
    const bytes = new Uint8Array(44 + frames * 2);
    const view = new DataView(bytes.buffer);
    const text = (offset: number, value: string) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
    text(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); text(8, "WAVE"); text(12, "fmt ");
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, "data"); view.setUint32(40, frames * 2, true);
    for (let i = 0; i < frames; i++) {
      let sample = 0;
      for (const channel of channels) sample += Number.isFinite(channel[start + i]) ? channel[start + i] : 0;
      sample = Math.max(-1, Math.min(1, sample / channels.length));
      view.setInt16(44 + i * 2, Math.round(sample < 0 ? sample * 32768 : sample * 32767), true);
    }
    chunks.push(bytes);
  }
  return chunks;
}

import { MAX_INLINE_LECTURE_BYTES } from "./lecture-analysis";

/** Sequentially transcribe independent chunks without persisting or caching results. */
export async function transcribeLectureChunks(options: {
  consent: boolean;
  chunks: ReadonlyArray<Uint8Array>;
  signal?: AbortSignal;
  transcribe: (chunk: Uint8Array, index: number, signal?: AbortSignal) => Promise<string>;
  onProgress?: (completed: number, total: number) => void;
}): Promise<string> {
  if (!options.consent) throw new Error("PROCESSING_CONSENT_REQUIRED");
  if (!options.chunks.length || options.chunks.length > 100 || options.chunks.some(chunk => !chunk.length || chunk.length > MAX_INLINE_LECTURE_BYTES)) throw new Error("INVALID_AUDIO_CHUNKS");
  const transcript: string[] = [];
  let totalLength = 0;
  for (let index = 0; index < options.chunks.length; index++) {
    if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    const text = await options.transcribe(options.chunks[index], index, options.signal);
    if (options.signal?.aborted) throw new DOMException("Cancelled", "AbortError");
    if (typeof text !== "string" || !text.trim()) throw new Error("EMPTY_TRANSCRIPTION");
    totalLength += text.length;
    if (totalLength > 120_000) throw new Error("TRANSCRIPTION_TOO_LONG");
    transcript.push(text.trim());
    options.onProgress?.(index + 1, options.chunks.length);
  }
  return transcript.join("\n\n");
}

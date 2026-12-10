import { encodeWavChunks } from "@/domain/audio-chunks";
import { transcribeLectureChunks } from "@/domain/lecture-batch";
import { LectureAnalysisSchema, type LectureAnalysis } from "@/domain/lecture-analysis";

async function request(form: FormData, signal: AbortSignal): Promise<unknown> {
  const response = await fetch("/api/lecture/analyze", { method: "POST", headers: { "x-murattab-client": "web" }, body: form, signal, cache: "no-store" });
  const body: { result?: unknown; error?: string } = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || "تعذّر تحليل التسجيل، حاول لاحقًا.");
  return body.result;
}

export async function analyzeRecording(blob: Blob, consent: boolean, signal: AbortSignal, onProgress: (completed: number, total: number) => void): Promise<LectureAnalysis> {
  if (!consent) throw new Error("الموافقة على إرسال الصوت للتحليل مطلوبة.");
  if (!blob.size || blob.size > 4_000_000) throw new Error("حجم الملف كبير للتحليل التجريبي. احتفظ به على جهازك وجرب مقطعًا أصغر.");
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer());
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    // Bound memory and request count while this is an experimental free-tier feature.
    if (!decoded.duration || decoded.duration > 180) throw new Error("النسخة التجريبية تدعم تسجيلًا يصل إلى 3 دقائق للتحليل. احتفظ بالتسجيل الكامل على جهازك.");
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * 16000), 16000);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const mono = await offline.startRendering();
    if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
    const chunks = encodeWavChunks([mono.getChannelData(0)], mono.sampleRate);
    const transcript = await transcribeLectureChunks({ consent, chunks, signal, onProgress, transcribe: async (chunk, _index, requestSignal) => {
      const form = new FormData();
      form.set("consent", "true"); form.set("action", "transcribe");
      form.set("audio", new Blob([chunk as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), "lecture.wav");
      const result = await request(form, requestSignal ?? signal);
      if (typeof result !== "string" || !result.trim()) throw new Error("تعذّر تفريغ أحد المقاطع.");
      return result;
    } });
    const form = new FormData(); form.set("consent", "true"); form.set("action", "analyze"); form.set("transcript", transcript);
    const result = LectureAnalysisSchema.safeParse(await request(form, signal));
    if (!result.success) throw new Error("تعذّرت قراءة نتائج التحليل.");
    return result.data;
  } finally { await context.close().catch(() => {}); }
}

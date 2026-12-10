import { LectureProvider } from "@/server/ai/lecture-provider";
import { createAnonymousClientKey, consumeExtractionRateLimit } from "@/server/ai/usage-guard";
import { MAX_INLINE_LECTURE_BYTES } from "@/domain/lecture-analysis";

export const runtime = "nodejs";
export const maxDuration = 60;
const MAX_REQUEST_BYTES = MAX_INLINE_LECTURE_BYTES + 16_384;
const noStore = { "Cache-Control": "private, no-store" };
const fail = (message: string, status: number) => Response.json({ error: message }, { status, headers: noStore });

async function boundedBody(request: Request): Promise<Uint8Array> {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > MAX_REQUEST_BYTES)) throw new Error("TOO_LARGE");
  if (!request.body) throw new Error("EMPTY");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      size += result.value.byteLength;
      if (size > MAX_REQUEST_BYTES) { await reader.cancel(); throw new Error("TOO_LARGE"); }
      chunks.push(result.value);
    }
  } finally { reader.releaseLock(); }
  const buffer = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.length; }
  return buffer;
}

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== new URL(request.url).origin) || (site && site !== "same-origin" && site !== "none") || request.headers.get("x-murattab-client") !== "web") return fail("طلب غير مسموح.", 403);
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) return fail("صيغة الطلب غير مدعومة.", 415);
  let form: FormData;
  try {
    const bytes = await boundedBody(request);
    form = await new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type") ?? "" }, body: bytes as Uint8Array<ArrayBuffer> }).formData();
  } catch { return fail("تعذّر قراءة الطلب أو تجاوز الحجم المسموح.", 413); }
  if (form.get("consent") !== "true") return fail("الموافقة على إرسال المحتوى للتحليل مطلوبة.", 400);
  const action = form.get("action");
  if (action !== "transcribe" && action !== "analyze") return fail("طلب التحليل غير صالح.", 400);
  const file = form.get("audio");
  const text = form.get("transcript");
  if (action === "transcribe" && (!(file instanceof Blob) || file.type !== "audio/wav" || file.size < 44 || file.size > MAX_INLINE_LECTURE_BYTES)) return fail("المقطع الصوتي غير صالح.", 400);
  if (action === "analyze" && (typeof text !== "string" || !text.trim() || text.length > 120_000)) return fail("نص المحاضرة غير صالح.", 400);
  if (process.env.LECTURE_AI_ENABLED !== "true" || !process.env.GEMINI_API_KEY || !process.env.GEMINI_LECTURE_MODEL) return fail("تحليل المحاضرات غير مهيأ حاليًا.", 503);
  const decision = consumeExtractionRateLimit(createAnonymousClientKey(request));
  if (!decision.allowed) return Response.json({ error: "تم بلوغ حد الطلبات. انتظر وحاول مجددًا." }, { status: 429, headers: { ...noStore, "Retry-After": String(decision.retryAfterSeconds) } });
  const provider = new LectureProvider({ apiKey: process.env.GEMINI_API_KEY, model: process.env.GEMINI_LECTURE_MODEL });
  try {
    const result = action === "transcribe" ? await provider.transcribe(new Uint8Array(await (file as Blob).arrayBuffer())) : await provider.analyze(text as string);
    return Response.json({ result }, { headers: noStore });
  } catch (error) {
    if (error instanceof Error && error.message === "INVALID_AUDIO_CHUNK") return fail("المقطع الصوتي غير صالح.", 400);
    if (error instanceof Error && error.message === "LECTURE_PROVIDER_RATE_LIMIT") return fail("بلغت خدمة التحليل الحد المتاح حاليًا. حاول لاحقًا.", 429);
    return fail("تعذّر تحليل المحاضرة. احتفظ بالتسجيل وحاول لاحقًا.", 502);
  }
}

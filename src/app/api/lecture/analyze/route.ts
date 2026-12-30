import { capacityEnabled, CapacityError, withIntelligenceClient } from "@/server/ai/capacity-budget";
import { createAnonymousClientKey } from "@/server/ai/usage-guard";
import { createHash } from "node:crypto";
import { LectureProvider } from "@/server/ai/lecture-provider";
import { MAX_INLINE_LECTURE_BYTES } from "@/domain/lecture-analysis";
import { supabaseRest } from "@/server/push/supabase-rest";

export const runtime = "nodejs";
export const maxDuration = 60;
const MAX_REQUEST_BYTES = MAX_INLINE_LECTURE_BYTES + 16_384;
const noStore = { "Cache-Control": "private, no-store" };
const fail = (message: string, status: number) => Response.json({ error: message }, { status, headers: noStore });

function configuredProvider(action: "transcribe" | "analyze") {
  const apiKey = (process.env.LECTURE_GEMINI_API_KEY || process.env.GEMINI_API_KEY)?.trim();
  const model = (action === "transcribe" ? process.env.GEMINI_LECTURE_TRANSCRIBE_MODEL : process.env.GEMINI_LECTURE_MODEL)?.trim();
  if (process.env.LECTURE_AI_ENABLED !== "true" || !apiKey || !model || !/^[\w.-]{1,100}$/.test(model) ||
    !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  if (process.env.VERCEL === "1" &&
    createHash("sha256").update(apiKey).digest("hex") !== process.env.LECTURE_FREE_KEY_SHA256) return null;
  return { apiKey, model };
}

function isSupportedRegion(request: Request) {
  // The free trial is offered to the Jordanian university audience only.
  return process.env.VERCEL !== "1" || request.headers.get("x-vercel-ip-country") === "JO";
}

export function GET(request: Request) {
  return Response.json({ available: Boolean(isSupportedRegion(request) && configuredProvider("transcribe") && configuredProvider("analyze")) }, { headers: noStore });
}

function isLectureWav(bytes: Uint8Array) {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.length >= 46 && view.length % 2 === 0 &&
    view.toString("ascii", 0, 4) === "RIFF" && view.readUInt32LE(4) === view.length - 8 &&
    view.toString("ascii", 8, 16) === "WAVEfmt " && view.readUInt32LE(16) === 16 &&
    view.readUInt16LE(20) === 1 && view.readUInt16LE(22) === 1 &&
    view.readUInt32LE(24) === 16000 && view.readUInt32LE(28) === 32000 &&
    view.readUInt16LE(32) === 2 && view.readUInt16LE(34) === 16 &&
    view.toString("ascii", 36, 40) === "data" && view.readUInt32LE(40) === view.length - 44;
}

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
  if (!isSupportedRegion(request)) return fail("التحليل التجريبي متاح حاليًا في الأردن.", 403);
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
  const audio = file instanceof Blob && action === "transcribe" ? new Uint8Array(await file.arrayBuffer()) : null;
  if (audio && !isLectureWav(audio)) return fail("المقطع الصوتي غير صالح.", 400);
  const config = configuredProvider(action);
  if (!config) return fail("تحليل المحاضرات غير متاح حاليًا.", 503);
  let retryAfter = 0;
  if (action === "transcribe" || !capacityEnabled()) {
  try {
    retryAfter = await supabaseRest<number>("rpc/reserve_lecture_ai_request", {
      method: "POST", body: "{}", signal: AbortSignal.any([request.signal, AbortSignal.timeout(4000)])
    });
    if (!Number.isInteger(retryAfter) || retryAfter < 0) throw new Error();
  } catch {
    return fail("تعذّر التحقق من حصة التحليل. حاول لاحقًا.", 503);
  }
  if (retryAfter > 0) return Response.json({ error: "بلغت التجربة حد الاستخدام المشترك. حاول لاحقًا." }, { status: 429, headers: { ...noStore, "Retry-After": String(retryAfter) } });
  }
  const provider = new LectureProvider({ ...config, signal: request.signal });
  try {
    const result = audio ? await provider.transcribe(audio) : await withIntelligenceClient(createAnonymousClientKey(request), () => provider.analyze(text as string));
    return Response.json({ result }, { headers: noStore });
  } catch (error) {
    if (error instanceof CapacityError) return fail("بلغت حصة التحليل المتاحة. حاول لاحقًا.", 429);
    if (error instanceof Error && error.message === "INVALID_AUDIO_CHUNK") return fail("المقطع الصوتي غير صالح.", 400);
    if (error instanceof Error && error.message === "LECTURE_PROVIDER_RATE_LIMIT") return fail("بلغت خدمة التحليل الحد المتاح حاليًا. حاول لاحقًا.", 429);
    return fail("تعذّر تحليل المحاضرة. احتفظ بالتسجيل وحاول لاحقًا.", 502);
  }
}

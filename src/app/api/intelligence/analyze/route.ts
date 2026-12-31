import { capacityEnabled, CapacityError, withIntelligenceClient } from "@/server/ai/capacity-budget";
import { StudyOptionsSchema, StudyGradingInputSchema } from "@/domain/intelligence";
import { STUDY_MAX_SLIDES, STUDY_MAX_IMAGES } from "@/domain/study-limits";
import { intelligenceEnabled, groqEnabled, IntelligenceError } from "@/server/ai/intelligence-gateway";
import { readStudyDocument, type StudySource } from "@/server/ai/study-documents";
import { analyzeStudySource, gradeStudyAnswers } from "@/server/ai/study-service";
import { consumeExtractionRateLimit, createAnonymousClientKey } from "@/server/ai/usage-guard";
import { supabaseRest } from "@/server/push/supabase-rest";

export const runtime = "nodejs";
export const maxDuration = 300;
const noStore = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => Response.json({ error }, { status, headers: noStore });
function available() {
  return intelligenceEnabled() && Boolean(process.env.XKIRO_API_KEY || process.env.GEMINI_API_KEY) &&
    Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}
export function GET() {
  return Response.json({ enabled: intelligenceEnabled(), capacity: capacityEnabled(), groq: groqEnabled(), available: available(), maxBytes: 3_000_000, maxPdfPages: 5, maxSlides: STUDY_MAX_SLIDES, maxImages: STUDY_MAX_IMAGES }, { headers: noStore });
}
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  if ((origin && origin !== new URL(request.url).origin) || (site && site !== "same-origin" && site !== "none") ||
    request.headers.get("x-murattab-client") !== "web") return fail("طلب غير مسموح.", 403);
  if (!available()) return fail("أدوات الدراسة غير متاحة حاليًا.", 503);
  if (!request.headers.get("content-type")?.startsWith("multipart/form-data;")) return fail("صيغة غير مدعومة.", 415);
  try {
    const reader = request.body?.getReader();
    if (!reader) return fail("الطلب فارغ.", 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const next = await reader.read();
        if (next.done) break;
        size += next.value.length;
        if (size > 3_200_000) { await reader.cancel(); return fail("الحد الأقصى للملف 3 ميجابايت.", 413); }
        chunks.push(next.value);
      }
    } finally { reader.releaseLock(); }
    const form = await new Request(request.url, {
      method: "POST", headers: { "content-type": request.headers.get("content-type")! }, body: Buffer.concat(chunks)
    }).formData();
    if (form.get("consent") !== "true") return fail("الموافقة الصريحة وبلوغ 18 عامًا مطلوبان لمعالجة المحتوى.", 400);
    const options = StudyOptionsSchema.safeParse({
      task: form.get("task"), language: form.get("language"), detail: form.get("detail"),
      difficulty: form.get("difficulty"), count: Number(form.get("count"))
    });
    if (!options.success) return fail("إعدادات الدراسة غير صالحة.", 400);
    const limit = consumeExtractionRateLimit(createAnonymousClientKey(request), Date.now(), { skipGlobal: capacityEnabled() });
    if (!limit.allowed) return Response.json({ error: "بلغت حد الطلبات، حاول لاحقًا." }, { status: 429, headers: { ...noStore, "Retry-After": String(limit.retryAfterSeconds) } });
    if (!capacityEnabled()) {
    const quota = await supabaseRest<number>("rpc/reserve_lecture_ai_request", { method: "POST", body: "{}", signal: AbortSignal.any([request.signal, AbortSignal.timeout(4000)]) });
    if (!Number.isInteger(quota) || quota < 0) return fail("تعذّر التحقق من الحصة.", 503);
    if (quota > 0) return Response.json({ error: "بلغت حصة التحليل المشتركة.", }, { status: 429, headers: { ...noStore, "Retry-After": String(quota) } });
    }
    const file = form.get("file");
    const text = form.get("text");
    if (!(file instanceof File) && (typeof text !== "string" || !text.trim() || text.length > 100_000)) return fail("أدخل نصًا أو اختر ملفًا.", 400);
    let source: StudySource;
    try {
      source = file instanceof File ? await readStudyDocument(file, request.signal) : { text: String(text), images: [], limitations: [] };
    } catch { return fail(`تعذّرت قراءة الملف. تحقق من الصيغة والحجم. يدعم PDF حتى 5 صفحات، وPPTX حتى ${STUDY_MAX_SLIDES} سلايد، وحتى ${STUDY_MAX_IMAGES} صورة ومجموع 16 ميجابكسل. صدّر صور Office غير المدعومة إلى PDF.`, 400); }
    if (options.data.task === "grade") {
      let grading;
      try { grading = StudyGradingInputSchema.safeParse(JSON.parse(String(form.get("grading")))); } catch { return fail("إجابات التقييم غير صالحة.", 400); }
      if (!grading.success) return fail("إجابات التقييم غير صالحة.", 400);
      return Response.json(await withIntelligenceClient(createAnonymousClientKey(request), () => gradeStudyAnswers(source, grading.data, options.data.language, request.signal, form.get("providerConsent") === "groq-v1")), { headers: noStore });
    }
    const output = await withIntelligenceClient(createAnonymousClientKey(request), () => analyzeStudySource(source, options.data, request.signal, form.get("providerConsent") === "groq-v1"));
    output.result.limitations = [...source.limitations, ...output.result.limitations].slice(0, 15);
    return Response.json(output, { headers: noStore });
  } catch (error) {
    if (error instanceof CapacityError) return Response.json({ error: error.code === "QUEUE_FULL" ? "قائمة الانتظار ممتلئة. حاول بعد قليل." : error.code === "CLIENT_BUDGET" ? "حجم الطلب يتجاوز حصتك المتبقية اليوم. جرّب محتوى أقصر أو حاول غدًا." : "بلغت خدمة التحليل ميزانيتها اليومية." }, { status: 429, headers: { ...noStore, "Retry-After": error.code === "QUEUE_FULL" ? "15" : "3600" } });
    if (error instanceof IntelligenceError && error.code === "BUSY") return fail("الخدمة مشغولة، حاول بعد قليل.", 429);
    if (request.signal.aborted) return fail("أُلغي التحليل.", 499);
    return fail("تعذّر إكمال التحليل. احتفظ بالمصدر وأعد المحاولة.", 502);
  }
}

import { CapacityError, capacityEnabled, withIntelligenceClient } from "@/server/ai/capacity-budget";
import { NextResponse } from "next/server";
import { GeminiScheduleExtractor } from "@/domain/ai/gemini-extractor";
import { IntelligenceScheduleExtractor } from "@/server/ai/intelligence-schedule-extractor";
import { intelligenceEnabled } from "@/server/ai/intelligence-gateway";
import { isSupportedMimeType, MAX_FILE_SIZE_BYTES } from "@/domain/ai/extraction-schema";
import { ScheduleExtractionResultSchema, type ScheduleExtractor } from "@/domain/models";
import {
  AiUsageGuardError,
  consumeExtractionRateLimit,
  createAnonymousClientKey,
  createExtractionCacheKey,
  runCachedExtraction
} from "@/server/ai/usage-guard";

export const runtime = "nodejs";
export const maxDuration = 60;
const PROVIDER_RETRY_AFTER_SECONDS = 15;

function isTrustedMurattabRequest(request: Request): boolean {
  const expectedOrigin = new URL(request.url).origin;
  const origin = request.headers.get("origin");
  if (origin && origin !== expectedOrigin) return false;

  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;

  // A non-safelisted custom header forces cross-origin browsers through CORS
  // preflight, while Murattab's own client sends it directly same-origin.
  return request.headers.get("x-murattab-client") === "web";
}

// Allows overriding extractor during integration tests if needed
let defaultExtractor: ScheduleExtractor | null = null;
export function setTestScheduleExtractor(extractor: ScheduleExtractor | null) {
  defaultExtractor = extractor;
}

export async function POST(request: Request) {
  if (!isTrustedMurattabRequest(request)) {
    return NextResponse.json(
      { success: false, error: "طلب التحليل غير مسموح من هذا المصدر." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    );
  }

  try {
    const formData = await request.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { success: false, error: "تعذر قراءة بيانات الطلب المرسلة." },
        { status: 400 }
      );
    }

    const consent = formData.get("consent");
    if (consent !== "true") {
      return NextResponse.json(
        { success: false, error: "الموافقة الصريحة على معالجة الملف مطلوبة لمتابعة التحليل." },
        { status: 400 }
      );
    }

    const file = formData.get("file");
    if (!file || !(file instanceof Blob)) {
      return NextResponse.json(
        { success: false, error: "يرجى اختيار ملف صالح للجدول الدراسي (صورة أو PDF)." },
        { status: 400 }
      );
    }

    if (!isSupportedMimeType(file.type)) {
      return NextResponse.json(
        { success: false, error: "نوع الملف غير مدعوم. الصيغ المسموحة هي: JPG، PNG، WebP، و PDF فقط." },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json(
        { success: false, error: "حجم الملف يتجاوز الحد الأقصى المسموح به (4 ميجابايت)." },
        { status: 400 }
      );
    }

    // Check API Key unless a test extractor is injected
    if (!defaultExtractor && !process.env.GEMINI_API_KEY && !(intelligenceEnabled() && process.env.XKIRO_API_KEY)) {
      return NextResponse.json(
        { success: false, error: "ميزة التحليل الذكي غير مهيأة في بيئة التشغيل الحالية." },
        { status: 503 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const cacheKey = createExtractionCacheKey(bytes, file.type);
    const clientKey = createAnonymousClientKey(request);

    const { result, source } = await runCachedExtraction(cacheKey, async () => {
      const rateLimit = consumeExtractionRateLimit(clientKey, Date.now(), { skipGlobal: capacityEnabled() });
      if (!rateLimit.allowed) {
        throw new AiUsageGuardError(rateLimit);
      }

      const extractor = defaultExtractor || (intelligenceEnabled() ? new IntelligenceScheduleExtractor() : new GeminiScheduleExtractor());
      return withIntelligenceClient(clientKey, () => extractor.extract({
        fileName: (file as any).name || "schedule_file",
        bytes,
        mimeType: file.type
      }));
    });

    const parsedResult = ScheduleExtractionResultSchema.parse(result);

    return NextResponse.json(
      {
        success: true,
        result: parsedResult
      },
      {
        headers: {
          "Cache-Control": "private, no-store",
          "X-Murattab-AI-Cache": source
        }
      }
    );
  } catch (error: any) {
    if (error instanceof CapacityError) return NextResponse.json(
      { success: false, error: error.code === "QUEUE_FULL" ? "قائمة التحليل ممتلئة. حاول بعد قليل." : "بلغت حصة التحليل اليومية المتاحة." },
      { status: 429, headers: { "Cache-Control": "private, no-store", "Retry-After": error.code === "QUEUE_FULL" ? "15" : "3600" } }
    );
    console.error("Schedule extraction error:", {
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : "UNKNOWN"
    });

    if (error instanceof AiUsageGuardError || error?.message === "AI_USAGE_GUARD_LIMITED") {
      const retryAfterSeconds =
        error instanceof AiUsageGuardError && Number.isFinite(error.retryAfterSeconds)
          ? error.retryAfterSeconds
          : 60;

      return NextResponse.json(
        {
          success: false,
          error:
            error instanceof AiUsageGuardError && error.scope === "client"
              ? "تم إرسال عدة طلبات تحليل خلال وقت قصير. انتظر قليلًا ثم حاول مرة أخرى."
              : "خدمة التحليل تستقبل عدة طلبات الآن. انتظر قليلًا ثم حاول مرة أخرى."
        },
        {
          status: 429,
          headers: {
            "Cache-Control": "private, no-store",
            "Retry-After": String(retryAfterSeconds),
            // Only short, global cooldowns should be retried automatically by
            // the client. A per-client limit may last several minutes.
            "X-Murattab-Analysis-Retryable": String(
              error instanceof AiUsageGuardError && error.scope === "global"
            )
          }
        }
      );
    }

    if (error.message === "AI_API_KEY_MISSING" || error.message === "GEMINI_API_KEY_MISSING") {
      return NextResponse.json(
        { success: false, error: "ميزة التحليل الذكي غير مهيأة في بيئة التشغيل الحالية." },
        { status: 503 }
      );
    }

    if (error.message === "AI_INVALID_KEY" || error.message === "GEMINI_API_INVALID_KEY") {
      return NextResponse.json(
        { success: false, error: "مفتاح التحليل غير صالح أو منتهي الصلاحية." },
        { status: 503 }
      );
    }

    if (
      error.message === "AI_MODEL_UNAVAILABLE" ||
      error.message === "GEMINI_MODEL_UNAVAILABLE" ||
      error.message?.includes("404")
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "نموذج التحليل غير متاح حاليًا. يرجى تحديث إعدادات مزود الذكاء الاصطناعي أو المحاولة لاحقًا."
        },
        { status: 503 }
      );
    }

    if (
      error.message === "AI_SERVICE_UNAVAILABLE" ||
      error.message === "GEMINI_SERVICE_UNAVAILABLE" ||
      error.message?.includes("503")
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "خدمة التحليل الذكي غير متاحة مؤقتًا أو مشغولة لدى مزود الخدمة. حاول مرة أخرى بعد قليل."
        },
        {
          status: 503,
          headers: {
            "Cache-Control": "private, no-store",
            "Retry-After": String(PROVIDER_RETRY_AFTER_SECONDS),
            "X-Murattab-Analysis-Retryable": "true"
          }
        }
      );
    }

    if (
      error.message === "AI_RATE_LIMITED" ||
      error.message === "GEMINI_RATE_LIMITED" ||
      error.message?.includes("429")
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "تم الوصول إلى حد الاستخدام المؤقت لخدمة التحليل. يرجى المحاولة لاحقًا."
        },
        { status: 429 }
      );
    }

    if (error.message === "AI_INVALID_INPUT_PDF_PAGE_LIMIT") {
      return NextResponse.json(
        {
          success: false,
          error: "ملف PDF يتجاوز الحد الأقصى للصفحات المدعومة للجدول الدراسي (بحد أقصى 5 صفحات)."
        },
        { status: 400 }
      );
    }

    if (error.message === "AI_INVALID_INPUT_PDF_TOO_LARGE") {
      return NextResponse.json(
        {
          success: false,
          error: "أبعاد صفحات ملف PDF تتجاوز الحد المسموح به للمعالجة الآمنة."
        },
        { status: 400 }
      );
    }

    if (error.message === "AI_INVALID_INPUT_PAYLOAD_TOO_LARGE") {
      return NextResponse.json(
        {
          success: false,
          error: "حجم البيانات الناتجة عن معالجة صفحات الجدول يتجاوز الحد الداخلي الآمن للإرسال."
        },
        { status: 400 }
      );
    }

    if (error.message === "AI_INVALID_INPUT" || error.message === "GEMINI_INVALID_INPUT") {
      return NextResponse.json(
        {
          success: false,
          error: "تعذر على مزود الذكاء الاصطناعي معالجة هذا الملف. يرجى التأكد من وضوح الصورة وصلاحيتها والمحاولة مجددًا."
        },
        { status: 400 }
      );
    }

    if (
      error.message === "AI_INVALID_RESPONSE" ||
      error.message === "EMPTY_AI_RESPONSE" ||
      error.message === "INVALID_JSON_FROM_AI"
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "تعذر قراءة نتائج التحليل من مزود الذكاء الاصطناعي. يرجى إعادة المحاولة."
        },
        { status: 502 }
      );
    }

    if (error.message === "AI_PROVIDER_TIMEOUT") {
      return NextResponse.json(
        { success: false, error: "استغرق تحليل الجدول وقتاً طويلاً. يرجى إعادة المحاولة أو التحقق من جودة الاتصال." },
        {
          status: 504,
          headers: {
            "Cache-Control": "private, no-store",
            "Retry-After": String(PROVIDER_RETRY_AFTER_SECONDS),
            "X-Murattab-Analysis-Retryable": "true"
          }
        }
      );
    }

    return NextResponse.json(
      { success: false, error: "حدث خطأ غير متوقع أثناء تحليل الجدول. يرجى إعادة المحاولة." },
      { status: 500 }
    );
  }
}

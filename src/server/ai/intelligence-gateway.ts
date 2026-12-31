import type { z } from "zod";
import { acquireCapacity, capacityEnabled, CapacityError } from "./capacity-budget";

export type IntelligenceImage = { mimeType: string; data: string; label: string; width?: number; height?: number };
type ProviderName = "xkiro" | "gemini" | "groq";
type Usage = { provider: ProviderName; model: string; durationMs: number; inputTokens: number | null; outputTokens: number | null; totalTokens: number | null; outcome: "success" | "failed" };
const usage: Usage[] = [];
let running = 0;

export function intelligenceEnabled() {
  return process.env.MURATTAB_INTELLIGENCE_ENABLED === "true";
}
export function groqEnabled() {
  return process.env.MURATTAB_GROQ_ENABLED === "true" && Boolean(process.env.GROQ_API_KEY) && capacityEnabled();
}
export function intelligenceUsage() {
  return usage.map(entry => ({ ...entry }));
}
export class IntelligenceError extends Error {
  constructor(public readonly code: "BUSY" | "UNAVAILABLE" | "INVALID_RESPONSE" | "CANCELLED") { super(code); }
}

/** Budget estimate, NOT the provider tokenizer. Actual reported usage always wins. */
export function estimateIntelligenceReservation(system: string, text: string, images: IntelligenceImage[], outputTokens: number) {
  return Math.ceil(Buffer.byteLength(system + text + images.map(image => image.label).join("\n"), "utf8") / 2) + outputTokens + images.reduce((sum, image) => {
    const { width, height } = image;
    // One 28px patch plus per-image overhead; unknown dimensions stay conservative.
    const bounded = Number.isSafeInteger(width) && Number.isSafeInteger(height) && width! > 0 && height! > 0 && width! * height! <= 16_000_000;
    return sum + (bounded ? 256 + Math.ceil(width! / 28) * Math.ceil(height! / 28) : 25_000);
  }, 0);
}

/** Server-only routing. Never logs prompts, files, outputs, credentials or provider error bodies. */
export async function generateIntelligence<T>(input: {
  system: string; text: string; images?: IntelligenceImage[]; schema: z.ZodType<T>; signal?: AbortSignal;
  validate?: (result: T) => boolean; fetchFn?: typeof fetch; geminiModel?: string; budgetMs?: number;
  repairInvalidResponse?: boolean; maxOutputTokens?: number;
  allowGroq?: boolean;
}): Promise<{ result: T; provider: ProviderName }> {
  if (!intelligenceEnabled()) throw new IntelligenceError("UNAVAILABLE");
  if (!capacityEnabled() && running >= 1) throw new IntelligenceError("BUSY");
  const primary = process.env.AI_PRIMARY_PROVIDER === "gemini" ? "gemini" : "xkiro";
  const providers: ProviderName[] = process.env.AI_FALLBACK_PROVIDER === "none" ? [primary] : [primary, primary === "xkiro" ? "gemini" : "xkiro"];
  if (input.allowGroq && groqEnabled() && !input.images?.length) providers.unshift("groq");
  const budgetMs = Math.min(input.budgetMs ?? 50_000, 240_000);
  const signal = AbortSignal.any([AbortSignal.timeout(budgetMs), ...(input.signal ? [input.signal] : [])]);
  running++;
  try {
    const textModels = ["qwen/qwen3.7-flash:free", "qwen/qwen3.8-max:free"];
    const candidates = providers.flatMap(provider => {
      if (provider !== "xkiro" || input.images?.length) return [{ provider, override: undefined as string | undefined }];
      const preferred = process.env.XKIRO_TEXT_MODEL;
      const extras = (process.env.XKIRO_TEXT_FALLBACK_MODELS || "").split(",").filter(model => textModels.includes(model));
      return [...new Set([preferred && textModels.includes(preferred) ? preferred : undefined, ...extras])].map(override => ({ provider, override }));
    });
    for (const { provider, override } of candidates) {
      let feedback = "";
      const key = provider === "groq" ? process.env.GROQ_API_KEY : provider === "xkiro" ? process.env.XKIRO_API_KEY : process.env.LECTURE_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
      const model = provider === "groq" ? "openai/gpt-oss-120b" : provider === "xkiro" ? override || process.env.XKIRO_MODEL || "qwen/qwen3.8-omni-flash:free" :
        input.geminiModel || process.env.GEMINI_LECTURE_MODEL || process.env.GEMINI_MODEL || "gemini-3.8-flash";
      if (!key || !model) continue;
      if (provider === "xkiro" && (!["qwen/qwen3.8-omni-flash:free", ...textModels].includes(model) || (process.env.XKIRO_BASE_URL && process.env.XKIRO_BASE_URL !== "https://api.xkiro.com/v1"))) continue;
      if (provider === "gemini" && !/^[\w.-]{1,100}$/.test(model)) continue;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal.aborted) throw new IntelligenceError("CANCELLED");
        const start = Date.now();
        const metric: Usage = { provider, model, durationMs: 0, inputTokens: null, outputTokens: null, totalTokens: null, outcome: "failed" };
        let retry = false;
        let capacity: Awaited<ReturnType<typeof acquireCapacity>> | undefined;
        try {
          const images = input.images ?? [];
          const system = input.system + feedback;
          const outputTokens = Math.min(provider === "groq" ? 4000 : 10000, Math.max(1000, Math.floor(input.maxOutputTokens ?? 10000)));
          const reservation = estimateIntelligenceReservation(system, input.text, images, outputTokens);
          // Skip large requests rather than trim the source to Groq's free TPM allowance.
          if (provider === "groq" && reservation > 7000) break;
          if (capacityEnabled()) capacity = await acquireCapacity(signal, provider === "groq" ? "groq" : "shared");
          if (capacity) await capacity.reserve(reservation);
          const url = provider === "groq" ? "https://api.groq.com/openai/v1/chat/completions" : provider === "xkiro" ? "https://api.xkiro.com/v1/chat/completions" : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const body = provider !== "gemini" ? {
            model, temperature: 0.1, ...(provider === "groq" ? { max_completion_tokens: outputTokens } : { max_tokens: outputTokens }), response_format: { type: "json_object" },
            messages: [{ role: "system", content: system }, { role: "user", content: [
              { type: "text", text: input.text },
              ...images.flatMap(image => [{ type: "text", text: image.label }, { type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.data}` } }])
            ] }]
          } : {
            systemInstruction: { parts: [{ text: system }] },
            contents: [{ role: "user", parts: [{ text: input.text }, ...images.flatMap(image => [{ text: image.label }, { inlineData: { mimeType: image.mimeType, data: image.data } }])] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: outputTokens, responseMimeType: "application/json" }
          };
          const response = await (input.fetchFn ?? fetch)(url, {
            method: "POST", headers: provider !== "gemini" ? { "Content-Type": "application/json", Authorization: `Bearer ${key}` } : { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(budgetMs * .7, 150_000))])
          });
          if (!response.ok) {
            retry = [408, 500, 502, 503, 504].includes(response.status) && response.headers.get("x-should-retry") !== "false";
            throw new IntelligenceError("UNAVAILABLE");
          }
          const data = await response.json();
          const incoming = data.usage?.prompt_tokens ?? data.usageMetadata?.promptTokenCount;
          const outgoing = data.usage?.completion_tokens ?? data.usageMetadata?.candidatesTokenCount;
          const measured = Number.isSafeInteger(incoming) && incoming >= 0 && Number.isSafeInteger(outgoing) && outgoing >= 0;
          // Record failed schema attempts too; missing usage never earns a refund.
          if (measured) {
            metric.inputTokens = incoming;
            metric.outputTokens = outgoing;
            const reportedTotal = data.usage?.total_tokens ?? data.usageMetadata?.totalTokenCount;
            metric.totalTokens = Number.isSafeInteger(reportedTotal) && reportedTotal >= incoming + outgoing ? reportedTotal : incoming + outgoing;
            if (capacity) await capacity.reconcile(reservation, metric.totalTokens!);
          }
          if (data.error) throw new IntelligenceError("UNAVAILABLE");
          const finish = provider !== "gemini" ? data.choices?.[0]?.finish_reason : data.candidates?.[0]?.finishReason;
          if (finish !== (provider !== "gemini" ? "stop" : "STOP")) {
            feedback = "\nThe previous result was incomplete. Regenerate a concise, COMPLETE JSON result within the output limit. Follow the requested limits for sections, questions and cards; keep explanations short.";
            // Safety refusals must not be re-prompted as repairs.
            if (finish === "length" || finish === "MAX_TOKENS") throw new IntelligenceError("INVALID_RESPONSE");
            throw new IntelligenceError("UNAVAILABLE");
          }
          const text = provider !== "gemini" ? data.choices?.[0]?.message?.content : data.candidates?.[0]?.content?.parts?.filter((part: { thought?: boolean }) => !part.thought).map((part: { text?: string }) => part.text ?? "").join("");
          if (typeof text !== "string" || text.length > 180_000) throw new IntelligenceError("INVALID_RESPONSE");
          let json: unknown;
          try { json = JSON.parse(text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "")); }
          catch { feedback = "\nYour previous attempt was not valid JSON. Regenerate the complete result from the original source using the required JSON structure only."; throw new IntelligenceError("INVALID_RESPONSE"); }
          const result = input.schema.safeParse(json);
          if (!result.success || (input.validate && !input.validate(result.data))) {
            // Only schema paths/codes enter retry instructions; never echo untrusted outputs.
            const paths = result.success ? "source references, question count or required question types" : result.error.issues.slice(0, 12).map(issue => `${issue.path.join(".")}: ${issue.code}`).join("; ");
            feedback = `\nThe previous attempt failed validation (${paths}). Regenerate the COMPLETE result from the original source. All answers must be nonempty; choice answers must exactly copy one unique choice. A matching question has ONE left-hand item and string choices, never pairs/objects or extra keys. Use only allowed source labels. Do not invent missing evidence or remove required questions.`;
            throw new IntelligenceError("INVALID_RESPONSE");
          }
          metric.outcome = "success";
          return { result: result.data, provider };
        } catch (error) {
          if (error instanceof CapacityError) { if (provider === "groq") break; throw error; }
          if (input.signal?.aborted) throw new IntelligenceError("CANCELLED");
          retry ||= input.repairInvalidResponse === true && error instanceof IntelligenceError && error.code === "INVALID_RESPONSE";
          retry ||= error instanceof TypeError;
          if (!retry || attempt === 1 || signal.aborted) break;
        } finally {
          // Settle BEFORE a repair/fallback reserves again; retain charges for unknown failures.
          await capacity?.release().catch(() => undefined);
          metric.durationMs = Date.now() - start;
          usage.push(metric);
          if (usage.length > 100) usage.shift();
        }
      }
    }
    throw new IntelligenceError("UNAVAILABLE");
  } finally {
    running--;
  }
}

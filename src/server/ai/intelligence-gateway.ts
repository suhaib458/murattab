import type { z } from "zod";
import { acquireCapacity, capacityEnabled, CapacityError } from "./capacity-budget";

export type IntelligenceImage = { mimeType: string; data: string; label: string };
type ProviderName = "xkiro" | "gemini";
type Usage = { provider: ProviderName; model: string; durationMs: number; inputTokens: number; outputTokens: number; outcome: "success" | "failed" };
const usage: Usage[] = [];
let running = 0;

export function intelligenceEnabled() {
  return process.env.MURATTAB_INTELLIGENCE_ENABLED === "true";
}
export function intelligenceUsage() {
  return usage.map(entry => ({ ...entry }));
}
export class IntelligenceError extends Error {
  constructor(public readonly code: "BUSY" | "UNAVAILABLE" | "INVALID_RESPONSE" | "CANCELLED") { super(code); }
}

/** Server-only routing. Never logs prompts, files, outputs, credentials or provider error bodies. */
export async function generateIntelligence<T>(input: {
  system: string; text: string; images?: IntelligenceImage[]; schema: z.ZodType<T>; signal?: AbortSignal;
  validate?: (result: T) => boolean; fetchFn?: typeof fetch; geminiModel?: string; budgetMs?: number;
}): Promise<{ result: T; provider: ProviderName }> {
  if (!intelligenceEnabled()) throw new IntelligenceError("UNAVAILABLE");
  if (!capacityEnabled() && running >= 1) throw new IntelligenceError("BUSY");
  const primary = process.env.AI_PRIMARY_PROVIDER === "gemini" ? "gemini" : "xkiro";
  const providers: ProviderName[] = process.env.AI_FALLBACK_PROVIDER === "none" ? [primary] : [primary, primary === "xkiro" ? "gemini" : "xkiro"];
  const budgetMs = Math.min(input.budgetMs ?? 50_000, 240_000);
  const signal = AbortSignal.any([AbortSignal.timeout(budgetMs), ...(input.signal ? [input.signal] : [])]);
  running++;
  let capacity: Awaited<ReturnType<typeof acquireCapacity>> | undefined;
  try {
    if (capacityEnabled()) capacity = await acquireCapacity(signal);
    const textModels = ["qwen/qwen3.7-flash:free", "qwen/qwen3.8-max:free"];
    const candidates = providers.flatMap(provider => {
      if (provider !== "xkiro" || input.images?.length) return [{ provider, override: undefined as string | undefined }];
      const preferred = process.env.XKIRO_TEXT_MODEL;
      const extras = (process.env.XKIRO_TEXT_FALLBACK_MODELS || "").split(",").filter(model => textModels.includes(model));
      return [...new Set([preferred && textModels.includes(preferred) ? preferred : undefined, ...extras])].map(override => ({ provider, override }));
    });
    for (const { provider, override } of candidates) {
      const key = provider === "xkiro" ? process.env.XKIRO_API_KEY : process.env.LECTURE_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
      const model = provider === "xkiro" ? override || process.env.XKIRO_MODEL || "qwen/qwen3.8-omni-flash:free" :
        input.geminiModel || process.env.GEMINI_LECTURE_MODEL || process.env.GEMINI_MODEL || "gemini-3.8-flash";
      if (!key || !model) continue;
      if (provider === "xkiro" && (!["qwen/qwen3.8-omni-flash:free", ...textModels].includes(model) || (process.env.XKIRO_BASE_URL && process.env.XKIRO_BASE_URL !== "https://api.xkiro.com/v1"))) continue;
      if (provider === "gemini" && !/^[\w.-]{1,100}$/.test(model)) continue;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (signal.aborted) throw new IntelligenceError("CANCELLED");
        const start = Date.now();
        const metric: Usage = { provider, model, durationMs: 0, inputTokens: 0, outputTokens: 0, outcome: "failed" };
        let retry = false;
        try {
          const images = input.images ?? [];
          const reservation = Buffer.byteLength(input.system + input.text, "utf8") + images.length * 25_000 + 10_000;
          if (capacity) await capacity.reserve(reservation);
          const url = provider === "xkiro" ? "https://api.xkiro.com/v1/chat/completions" : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
          const body = provider === "xkiro" ? {
            model, temperature: 0.1, max_tokens: 10000, response_format: { type: "json_object" },
            messages: [{ role: "system", content: input.system }, { role: "user", content: [
              { type: "text", text: input.text },
              ...images.flatMap(image => [{ type: "text", text: image.label }, { type: "image_url", image_url: { url: `data:${image.mimeType};base64,${image.data}` } }])
            ] }]
          } : {
            systemInstruction: { parts: [{ text: input.system }] },
            contents: [{ role: "user", parts: [{ text: input.text }, ...images.flatMap(image => [{ text: image.label }, { inlineData: { mimeType: image.mimeType, data: image.data } }])] }],
            generationConfig: { temperature: 0.1, maxOutputTokens: 10000, responseMimeType: "application/json" }
          };
          const response = await (input.fetchFn ?? fetch)(url, {
            method: "POST", headers: provider === "xkiro" ? { "Content-Type": "application/json", Authorization: `Bearer ${key}` } : { "Content-Type": "application/json", "x-goog-api-key": key },
            body: JSON.stringify(body), cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(budgetMs * .7, 150_000))])
          });
          if (!response.ok) {
            retry = [408, 500, 502, 503, 504].includes(response.status) && response.headers.get("x-should-retry") !== "false";
            throw new IntelligenceError("UNAVAILABLE");
          }
          const data = await response.json();
          if (capacity) {
            const incoming = Number(data.usage?.prompt_tokens ?? data.usageMetadata?.promptTokenCount);
            const outgoing = Number(data.usage?.completion_tokens ?? data.usageMetadata?.candidatesTokenCount);
            if (Number.isSafeInteger(incoming) && Number.isSafeInteger(outgoing)) await capacity.reconcile(reservation, incoming + outgoing);
          }
          if (data.error) throw new IntelligenceError("UNAVAILABLE");
          const finish = provider === "xkiro" ? data.choices?.[0]?.finish_reason : data.candidates?.[0]?.finishReason;
          if (finish !== (provider === "xkiro" ? "stop" : "STOP")) throw new IntelligenceError("INVALID_RESPONSE");
          const text = provider === "xkiro" ? data.choices?.[0]?.message?.content : data.candidates?.[0]?.content?.parts?.filter((part: { thought?: boolean }) => !part.thought).map((part: { text?: string }) => part.text ?? "").join("");
          if (typeof text !== "string" || text.length > 180_000) throw new IntelligenceError("INVALID_RESPONSE");
          const result = input.schema.safeParse(JSON.parse(text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, "")));
          if (!result.success || (input.validate && !input.validate(result.data))) throw new IntelligenceError("INVALID_RESPONSE");
          metric.inputTokens = Number(data.usage?.prompt_tokens ?? data.usageMetadata?.promptTokenCount ?? 0);
          metric.outputTokens = Number(data.usage?.completion_tokens ?? data.usageMetadata?.candidatesTokenCount ?? 0);
          metric.outcome = "success";
          return { result: result.data, provider };
        } catch (error) {
          if (error instanceof CapacityError) throw error;
          if (input.signal?.aborted) throw new IntelligenceError("CANCELLED");
          retry ||= error instanceof TypeError;
          if (!retry || attempt === 1 || signal.aborted) break;
          await new Promise(resolve => setTimeout(resolve, 300));
        } finally {
          metric.durationMs = Date.now() - start;
          usage.push(metric);
          if (usage.length > 100) usage.shift();
        }
      }
    }
    throw new IntelligenceError("UNAVAILABLE");
  } finally {
    await capacity?.release().catch(() => undefined);
    running--;
  }
}

# Study upload and result reliability

## Changes

- PPTX accepts up to 60 slides and 24 images, retaining the existing 3MB file, 20MB expanded archive, 400-entry, 8MB entry, 100K text and 14MB base64 limits. PDF remains limited to five pages. No source is truncated to fit.
- Validate image metadata on the server: actual PNG/JPEG/WebP format, no animation, and 16 million cumulative pixels. Original image bytes are retained. `sharp` is a direct pinned dependency at the version already used by Next.js.
- Preserve presentation order and label embedded images using local slide relationships. External relationships are never fetched. Office extraction is still not a full render of slide shapes/layout; the existing limitation remains visible.
- Study prompts specify question type enums, flat single-item matching, choice/answer identity, compact output and valid source labels. Sparse sources receive fewer practice items. A result must still pass the strict schema, reference and exam-count/type checks. No missing answers are guessed or invalid questions silently discarded.
- A study request can regenerate an invalid/truncated response once per existing provider candidate, within the existing two-attempt and 240-second ceiling. Safety refusals and quota exhaustion are not repair prompts. Gemini remains the existing fallback; no additional models or paid resources were enabled.
- Release and settle each attempt before acquiring the next repair/fallback lease. Daily/client budgets and four active leases remain unchanged; no database migration is required. Unknown failures retain their reservation. Reported usage is recorded even when parsing/schema validation fails; unavailable usage is `null`, not zero. Provider totals, when available, include usage beyond prompt/completion subtotals.

The reservation is a **heuristic**, not the provider's tokenizer: half the UTF-8 text/label bytes, one token per 28px vision patch plus 256/image, and the requested output ceiling. Unknown image dimensions retain the old 25K/image reservation. Measured provider usage replaces the estimate, including overages. The 900K ledger is a nominal operating guard, not an exact advance bound on upstream billing. Cancellation/unknown failures and leases expiring after disconnects can consume conservative reservations.

The provider itself explains that Qwen JSON mode is a prompt instruction, not an enforced schema: [structured output](https://docs.xkiro.com/guides/structured-output/). Its count endpoint is also model-independent and approximate: [count tokens](https://docs.xkiro.com/api/count-tokens/). Runtime validation and charged retries remain necessary.

## Consented local live sample

The supplied source documents and generated contents are private local files, not committed fixtures. The final sample used the real free Qwen Omni and real shared budget RPC, with Gemini disabled **only in the local diagnostic process**. No Production flags or limits were changed during sampling.

| Sample | Complete source read | Attempts | Input / output per attempt | Charged total | Time |
| --- | --- | --- | --- | --- | --- |
| Small PDF | 1 page | 1 | 1906 / 1106 | 3012 | 22.8s |
| Presentation | 48 slides / 19 images | 2 | 14098 / 2937, then 14177 / 2025 | 33237 | 99.1s |

Both final outputs passed schema/reference validation. The first presentation response failed validation and is included in the total. Earlier diagnostic attempts also consumed tokens and are not part of the table's final-run totals. A response passing validation does **not** establish that every statement is academically correct. Spot checks confirmed the main source fields/topics; supplementary interpretations and terminology can still be inaccurate, so the existing instruction to review with the source remains essential.

At these observed costs, 200 small-PDF requests would be about 602400 tokens; 200 long-presentation requests with the observed repair would be 6647400 tokens. These are two-sample scenarios, not a workload distribution or a guarantee of 200 completed analyses/day. No 200-request or simultaneous-user AI load test was run.

## Verification

Synthetic regressions cover empty answers, malformed JSON, invalid matching objects, invented references, exam count/types, bounded correction, Gemini fallback, cancellation, truncation vs safety refusal, failed-attempt usage, missing usage, per-attempt refunds and complete 48-slide/19-image ingestion. Over-limit slides/images/pixels are rejected rather than truncated.

Browser checks use synthetic mocked responses for consent, retaining the source on failure, retry/results, no automatic microphone start, and fitting a 320px viewport. They do not make live AI calls or establish physical iPhone recording, background operation or network reliability.

Final local validation: TypeScript, lint, all 395 unit tests and Production build passed. Recorder/study browser suites passed 11 tests with three platform-specific skips across Chromium desktop and WebKit mobile emulation. Physical iPhone/Safari and real mobile networks still require device testing.

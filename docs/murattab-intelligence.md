# Murattab Intelligence

Feature-flagged server-side Qwen/Gemini routing and academic study tools. Production activation requires owner approval.

## Setup

Configure the reviewed Preview branch with the variables documented in .env.example.

- MURATTAB_INTELLIGENCE_ENABLED=true
- XKIRO_API_KEY, kept server-side
- XKIRO_BASE_URL=https://api.xkiro.com/v1
- XKIRO_MODEL=qwen/qwen3.8-omni-flash:free
- AI_PRIMARY_PROVIDER=xkiro
- AI_FALLBACK_PROVIDER=gemini (or none)
- GEMINI_API_KEY and an approved GEMINI_LECTURE_MODEL or GEMINI_MODEL
- SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the existing shared atomic quota

The gateway restricts xKiro to the verified free model and endpoint. Disable the feature flag to restore the original schedule and lecture text paths. Existing recorder eligibility and quotas are preserved. Audio transcription continues through the existing Gemini path. Recorder consent names both providers when the flag is enabled.

The xKiro credential is configured as a Secret specifically for `codex/murattab-intelligence`. Preview still lacks the quota service configuration. The endpoint fails closed until that configuration is supplied. Vercel's existing Production quota credentials are non-readable Secrets, so CLI sign-in alone does not make them available for copying. Supply the approved Preview quota credentials locally, then configure them specifically for the reviewed branch. Do not widen access to production service credentials across arbitrary preview branches.

## Safety and usage

The current student flow is anonymous. The new endpoint uses existing same-origin/custom-header checks, explicit consent, anonymous client burst limits and the shared Supabase request quota. Client counters and the single-operation concurrency gate are per function instance, while the database quota is shared. These counters do not prove a student's identity.

Study contents are not cached. Up to 100 in-memory gateway metrics record provider, model, duration, token counts and outcome only. There is no public metrics endpoint. No prompts, files, transcripts, outputs, keys or account identities are logged.

Each provider gets at most two attempts. Only transient network or HTTP 408/5xx failures retry. Quota failures, invalid JSON, invalid schemas and truncated responses switch to fallback or fail closed. Requests and cancellation have bounded deadlines. Study requests have a 240-second budget under a 300-second function. Existing schedule/recorder operations retain a 50-second gateway budget.

## Input boundaries

| Input | Processing |
| --- | --- |
| TXT or pasted text | UTF-8, up to 100,000 characters |
| PNG/JPG/WEBP | Signature-checked vision input |
| PDF | Every page rasterized, maximum 5 pages and existing pixel budget |
| PPTX | Presentation relationship order, XML text/chart values/notes and embedded raster images, maximum 30 slides |
| DOCX | Ordered paragraph/table/math text and embedded raster images |

Study files are limited to 3 MB. Schedule import retains its 4 MB limit. Office archives have a 20 MB total expansion budget, 8 MB per entry, 400 entries, and 12 images. DTD/entity declarations, macros, malformed files and unsupported embedded image formats are rejected. External relationships are never fetched.

Office extraction is not a complete Office renderer. Shape geometry, SmartArt, chart layout and each image's slide association cannot be guaranteed. This limitation is disclosed in the interface and results. Export complex Office documents to PDF for visual fidelity. Page numbers are not invented for DOCX.

Text is split into labelled 12,000-character chunks within one bounded request to preserve order and avoid duplicate calls. Arbitrary-length hierarchical summarization is not implemented. Oversized sources are rejected explicitly.

## Study behavior

The workbench provides summary detail, Arabic/English, question explanation, flashcards and exams with 1–30 questions at three difficulty levels. Exams of at least five questions must include multiple choice, true/false, fill blank, short answer and matching. Matching uses one item with possible matches per question.

All outputs are validated with Zod. Choice answers must match a unique provided choice. Objective answers are compared locally with case/spacing normalization. Short responses can be self-assessed against the model rubric. After submission, a separate explicit action sends the original source and answers for AI grading and additional grounded practice. AI evaluation is validated for complete, ordered question coverage. Scores identify reviewed items, explanations and weak topics and allow retakes. AI marking still requires student review.

Source references and answers require student verification. Documents are treated as untrusted data. Results are rendered as React text, with no HTML execution or provider tools. No secret-bearing system messages are sent.

Results are temporary. Existing recording downloads remain available. No new lecture archive, authentication system or student database migration is introduced.

## Provider verification and limits

GET /v1/models returned the requested free ID, 1,000,000-token context and 65,536-token maximum output. Initial live synthetic Arabic and English JSON checks took 8.8 and 5.9 seconds. See intelligence-live-results.json for the broader synthetic test outcomes, including failures. These fixtures do not establish general academic accuracy.

Qwen JSON mode is prompt-based rather than a hard syntax guarantee. Direct Qwen audio is unverified and disabled. The marketing description mentions audio while the capability table lists text/image/video.

Published free allowance is 500K tokens/day, or 1M after Telegram verification, resetting at midnight UTC. The authenticated usage endpoint returned a 1,000,000-token daily limit for the supplied account, 32,152 tokens used at the time of the check, and null monthly-limit fields. Null fields do not establish an unlimited monthly entitlement.

xKiro forwards content upstream and may retain failed requests for diagnostics for about 12 hours. Terms restrict redistribution/resale without written permission. Public multi-user activation needs owner review of the applicable terms and privacy notices. No subscription or wallet top-up was made.

The supplied Gemini key has no locally verified billing-disabled binding. Live Gemini comparison is pending that verification. Automated fallback tests use synthetic mocked responses. Early live short-answer grading attempts failed while connectivity to the upstream endpoint was unavailable. After connectivity returned, a live check correctly marked a matching answer true and a contradicting answer false. The report preserves the failed attempts. Wider grading-quality validation is still needed.

## Verification commands

Run pnpm typecheck, pnpm lint, pnpm test, pnpm build and appropriate Playwright checks.

For live checks, use Node's --env-file option with scripts/intelligence-live-check.ts and --live. Credentials are loaded by the process and never printed. The output report contains only synthetic test outcomes and usage metrics.

Physical iOS recording, long recordings, real student documents and wider adversarial prompt robustness need further validation before activation.

## Official sources

- https://docs.xkiro.com/
- https://xkiro.com/models/qwen/qwen3.8-omni-flash:free
- https://docs.xkiro.com/guides/pricing/
- https://docs.xkiro.com/guides/structured-output/
- https://docs.xkiro.com/api/usage/
- https://xkiro.com/privacy
- https://xkiro.com/terms
- https://vercel.com/docs/functions/configuring-functions/duration

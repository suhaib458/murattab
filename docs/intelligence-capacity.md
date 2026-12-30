# Capacity and study workspace review

This branch changes only the lectures/study page visually. Navigation, other pages and personal schedules retain their existing styles and behavior. The reference layout is interpreted with scoped pink glass tokens, responsive tool buttons, a native file picker/drop zone, source text, settings and explicit consent. A decorative vector illustration replaces the reference's rendered illustration; this is not a pixel-identical reproduction. Recorder remains accessible in a disclosure on the same page. A 3 MB single-file limit and existing PDF/slide boundaries remain truthful; the reference's 5 files/30 MB claims are not implemented or advertised.

## Opt-in capacity

MURATTAB_CAPACITY_ENABLED=true switches text study/exam/grading and schedule gateway operations onto a database-backed admission and reservation ledger. Default false keeps the existing Production behavior, including the 12-request legacy quota. The additive migration creates only new, RLS-protected tables and a service-role-only RPC. No source text, uploaded files, recordings or student records enter those tables. Anonymous client hashes and short-lived tickets are stored. Counters retain the current and previous two UTC dates.

The shared ledger admits at most 500 total tickets, with four active gateway operations across instances and FIFO admission for waiting tickets. Queue waiting shares each route's existing timeout budget (50 seconds for schedule/legacy text, 240 seconds for study). It is NOT a durable background job system: late tickets can time out, cancellation removes a ticket, and a reload does not resume a job. It does not establish support for 500 completed concurrent analyses or 1500 daily AI users. A full deployment load benchmark has not been run.

A 900,000-token UTC daily admission budget leaves a nominal 100,000-token reserve against the supplied account's previously verified 1M/day allowance. Each anonymous client has a 60,000-token daily budget. Client hashes use the existing IP/browser/language identity and can group people behind the same network; this is not a student account quota. Existing per-client burst limits remain; the old per-instance global burst cap is skipped only when distributed guarding is enabled.

Each provider attempt first reserves UTF-8 source/system bytes + 25,000 per image + the 10,000 maximum output tokens. This is an admission estimate, not an exact vision tokenizer. Actual provider usage settles the reservation, including overestimates and underestimates. Failed requests with unreported usage remain conservatively charged. Underestimates/in-flight calls can overrun the nominal admission budget; usage from other apps using the same account is not tracked. This is not a guaranteed account-level token ceiling. Only the previously approved free xKiro endpoint/model allowlist is accepted; no paid model IDs or paid credits were enabled.

Text generation from recorded lectures uses the new gateway ledger when enabled. Gemini audio transcription preserves its separate eligibility/free-key checks and legacy quota. This change does not expand the Gemini audio allowance.

## Additional models

Optional text-only routing supports provider IDs qwen/qwen3.7-flash:free and qwen/qwen3.8-max:free, while image inputs remain on the verified Omni vision path. Gemini fallback remains configurable. Tiny Arabic JSON probes passed previously; subsequent structured study checks were unavailable/failed and are preserved in capacity-model-results.json. The additional text model variables remain UNSET in the reviewed Preview. Do not rely on those models before successful live schema/content checks. Model names/capabilities are those returned by xKiro, not an independent upstream certification.

## Verification

- SQL transaction check scripts/check-capacity.sql admitted 500 synthetic tickets, exactly four active, rejected ticket 501, and enforced client/global token caps. All fixtures rolled back. This is an admission logic simulation in the real database, not a 500-user end-to-end load test.
- A five-operation gateway integration used the real quota RPC and a synthetic local provider: all five completed, with a peak of four active calls. No AI provider calls were made in that check; its ledger counts 45 synthetic usage tokens conservatively. See capacity-integration-results.json.
- Unit tests cover settlement/refunds, unknown-usage failures, underestimates, cancellation cleanup, budget rejection, context isolation and removal of the old global burst bottleneck.
- TypeScript, lint, 381 unit tests and the build passed. Browser checks passed 9 tests (3 platform-specific skips).
- UI tests cover source retention after failure, quizzes/cards/grading, tool selection, file removal, mobile/desktop overflow and existing recording consent/cancellation behavior.
- Physical iPhone recording and end-to-end infrastructure load tests remain necessary.

Production code/flags must not be changed by this branch's Preview rollout until a separate release approval. The additive database objects are inert for the existing Production build.

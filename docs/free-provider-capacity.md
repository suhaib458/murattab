# Free provider capacity rollout

## Verified account resources

The xKiro usage endpoint reported a 1,000,000-token daily free allowance. No further Telegram bonus is available for this already-verified allowance. Groq's logged-in billing page showed Free / $0 / Current Plan. Its actual organization limits for `openai/gpt-oss-120b` were 10 requests/minute, 100/day, 8000 tokens/minute and 200000/day. No billing upgrade or payment method was added.

The previously exposed setup credential was revoked and replaced. The replacement expires March 31, 2027 and was saved in the owner's ignored local environment file, never Git or a client bundle. Renew before expiration to retain the added provider.

## Routing and consent

`MURATTAB_GROQ_ENABLED=true`, a server-side `GROQ_API_KEY`, enabled distributed capacity, and the submitted `providerConsent=groq-v1` are all required. The updated study consent names Groq and its possible diagnostic retention. Old clients without the new version retain xKiro/Gemini only. This version marker supplements the required consent checkbox; it is not an identity/authentication mechanism.

Only image-free study/AI-grading requests are eligible. Groq receives no source images; image-bearing documents, long text, schedule imports and recorded-audio/transcript processing retain their existing providers and consent. PPTX/DOCX/TXT without embedded images can qualify. PDFs continue using the existing complete page-image path. No PDF illustrations are discarded to force text-only processing. PDF text/visual classification is deferred until it can be verified to preserve source coverage.

The Groq model is fixed to `openai/gpt-oss-120b`. Requests whose reservation exceeds 7000 tokens skip Groq without truncating the source. Groq outputs are capped at 4000 tokens including model reasoning. All result schema, citation and exam-count/type checks remain active. Invalid results get the existing bounded repair; HTTP 429 is not repeated. Provider errors, full capacity or exhausted Groq budgets fall through to existing xKiro/Gemini routing. Existing `AI_FALLBACK_PROVIDER=none` still disables the legacy fallback when configured.

## Independent operating budget

The additive `groq_capacity` RPC uses separate RLS-protected daily counters and tickets. Only service-role execution is permitted. It reserves up to 180000 tokens and 90 attempts/day across all app instances, one active Groq lease and 60000 tokens/client. Unknown failed attempts remain conservatively charged, measured totals are reconciled, and failed attempts count toward the request limit. Busy Groq work immediately falls through rather than waiting behind this one-slot pool. Provider minute/rolling limits can still return 429; the daily UTC guard is not a precise replica of upstream token-bucket timing.

Existing shared budgets remain 900000 tokens/day and four active leases. Nominal combined app allowance is therefore **1080000 tokens/day**, of which the additional 180000 are usable only for Groq-eligible traffic. The separate client pools can total up to 120000/client across both pools; anonymous hashes are not verified student identities. No global hosting limit or provider quota was increased by changing a numeric setting alone. Max five active provider calls across pools is not a verified five-user or hosting capacity guarantee.

## Checks

- TypeScript, lint, 401 unit tests and build passed.
- Desktop Chromium / mobile WebKit browser suites: 11 passed, three platform-specific skips. Physical iPhone testing remains.
- Real database transactions verified the 90-attempt, 180K-token and 60K-client guards and denied anonymous/browser-role RPC access; every synthetic database fixture was rolled back.
- Synthetic live Arabic summary: Groq, 2247 total tokens, 2.7 seconds; five-type exam: Groq, 2171 tokens, 2.3 seconds. Both passed strict validation through the actual new quota RPC. These small samples are not a workload average or an academic quality guarantee.
- At those sample costs the added pool could arithmetically fit roughly 80 requests/day, subject to request/minute limits, retries, failures and request size. This is not a promise of 80 additional students or 200 large presentations/day.

Official references: [Groq rate limits](https://console.groq.com/docs/rate-limits), [data handling](https://console.groq.com/docs/your-data), [xKiro usage](https://docs.xkiro.com/api/usage/).

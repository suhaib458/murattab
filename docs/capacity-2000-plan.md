# Operating target: 2000 daily users / 200 daily study requests

Owner-selected demand: 2000 students using the app daily, of whom approximately 200 submit one study analysis each. Daily population is not concurrent load, and anonymous visitor/client hashes are not verified student accounts.

## Measured baseline

Local warm Next.js build, ten HTTP workers, 2000 synthetic journeys, four page documents per journey: 8000 requests, zero HTTP/network failures, 29.268 seconds total. Route p95 latencies: home 40ms, schedule 40ms, calendar 54ms, lectures 127ms. Raw document bytes totaled 29,375,469. These are loopback renderer measurements, not a Vercel/CDN, device, internet, database or 2000-browser capacity certification. See capacity-2000-baseline.json and scripts/capacity-baseline.ts. The benchmark is restricted to localhost and cannot generate Production load or AI calls.

## Narrow performance change

The 4,235,000-byte splash video is byte-for-byte unchanged. Its URL now includes a build-generated content fingerprint. Only that exact fingerprint receives one-year immutable caching; unversioned and mismatched URLs retain revalidation. Build setup regenerates the manifest when the video changes. The service worker continues bypassing video/range requests, including query-versioned URLs. No layouts, user data, consent, AI limits or recording behavior changed.

Browser probes with one mobile-sized Chromium context and two page opens verified the new cache headers and successful splash dismissal. Service workers were blocked to isolate browser HTTP caching. Resource Timing does not reliably include all video range transfer, so the reports do NOT quantify total bandwidth savings or prove every media request is a cache hit. Before/after reports are capacity-browser-probe-before.json and capacity-browser-probe-after.json.

## Bandwidth gate

The connected Vercel team reports Hobby. Official documentation lists 100GB/month included Fast Data Transfer: https://vercel.com/docs/plans/hobby . CDN-to-device asset transfers count toward it: https://vercel.com/docs/manage-cdn-usage . Cache policy documentation: https://vercel.com/docs/caching/cache-control-headers . Check current plan/usage again before launch; no plan upgrade or paid service was enabled.

A full uncached video download for 2000 visits/day would total 8.47GB/day, or 254.1GB in 30 days, before other assets. This is a scenario, not measured billing. A fixed cohort of 2000 students with retained video caches would require about 8.47GB for their first complete video downloads, plus future cache misses and other traffic. Cache eviction, changed devices and genuinely new students can increase traffic. Caching does not reduce the first cold download. Infrastructure acceptance therefore requires measured monthly-projected transfer to fit the actual plan, with at least 20% operational headroom.

## AI feasibility gate

The existing nominal daily gateway budget is 900,000 estimated/settled tokens. For 200 daily requests, the arithmetic ceiling is 4500 tokens per request on average INCLUDING inputs, outputs, retries and conservatively charged unreported failures. Aim below 4000 (800,000/day), leaving 100,000 inside the ledger as operating headroom. This is a planning threshold, not a newly enforced per-request truncation or an observed academic workload average.

| Average charged tokens/request | 200 requests/day | Against 900K nominal budget |
| --- | --- | --- |
| 2000 | 400,000 | Fits arithmetically |
| 4000 | 800,000 | Fits with 100K headroom |
| 4500 | 900,000 | No headroom |
| 6000 | 1,200,000 | Does not fit |

All gateway tasks share this pool, including schedule import and optional AI grading. A second AI grading action is another request. Gemini audio transcription retains its separate legacy quota; 200 daily study requests does not imply 200 recorded-lecture transcriptions. Provider daily limits, reliability and any separate monthly restrictions must still be verified. Additional model IDs are not extra independent quotas.

The recent live Production smoke used Gemini fallback. Extra xKiro models remain disabled after unsuccessful/unavailable structured checks. Unknown provider failures are charged conservatively; repeated failures can exhaust the app ledger well before 200 completed outputs. Do not promise 200 successful analyses/day based on token arithmetic alone.

## Checks for this branch

TypeScript, lint, 381 unit tests and build passed. Splash browser checks passed three tests with one platform-specific skip; PWA checks passed three tests with three platform-specific skips. Two old test setup issues were corrected: the offline fixture now addresses the existing v7 runtime cache, and local WebKit tests strip the HTTPS upgrade directive only on their HTTP test server. Production security headers are unchanged.

## Remaining acceptance work

1. Observe a consented representative mix of short text, scanned PDF, slides and exams; collect only aggregate charged tokens, success rates and latency, never document contents. Verify <=4000 mean charged tokens and required quality. Do not silently shorten files or disable output validation to meet this number.
2. Verify upstream reliability and independent free-provider quotas before adopting any additional model/provider. Do not purchase credits or enable paid models without the owner's budget decision.
3. Run authorized staging browser/network tests with explicit workload/rate and no Production student traffic. Validate a proposed 20-browser peak, errors <1%, and acceptable page usability after the existing splash. The current ten-worker HTTP result does not satisfy this browser gate.
4. Measure real CDN transfer/cache misses and function/database usage for a small rollout, then increase the cohort in steps. Test physical iPhone/Safari and Jordanian networks. Retain rollback capability.

Status: local renderer baseline and cache improvement verified; 2000-DAU hosting and 200-successful-study-requests/day certification remain pending these gates. No new Production load test, AI volume run, budget expansion, provider adoption, account/migration or Production release was performed by this branch.

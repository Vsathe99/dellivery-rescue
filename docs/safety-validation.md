# Consent and TMS recovery validation

*Historical benchmark on the preceding version. See the [current Docker walkthrough](live-inbox.md) to evaluate this release.*

23 December 2026 · [Case results](safety-results.csv)

## Conversation results

| Suite | Offline | Gemini-assisted replay | Cases using a model decision |
|---|---:|---:|---:|
| Pilot pack | 300/300 | 300/300 | 177 |
| Original challenges | 60/60 | 60/60 | 36 |
| Independent review | 36/36 | 36/36 | 22 |
| Total | 396/396 | 396/396 | 235 |

All 17 previously failing review cases now pass. The same 36 transcripts and target effects are preserved in tests/review-cases.ts. The regression tests also check the absence of an unsafe proposal, the expected delivery day and slot, explicit consent, opt-out silence and the order of changes for the address plus reattempt case.

The 396 conversations contained 716 customer turns and 21 no-reply cases. Each run used an isolated synthetic TMS and a fixed IST clock. The assisted run reused earlier masked inputs and used two new Gemini 3.1 Flash-Lite requests for 21 distinct new inputs. In total the replay used 151 distinct masked model requests. The remaining 161 conversations used local handling. All cached decisions were present. These results measure the specified outcomes, not every possible wording or live model variation. No paid fallback was added.

## Failure recovery

The 70 Node tests include all 36 review scenarios. Separate compiled Worker checks exercise the HTTP evaluation hooks against a synthetic TMS. The following failure modes were injected locally.

| Condition | Observed result |
|---|---|
| 422 followed by objection and another yes | No retry and no booking. A fresh offer and explicit confirmation used a new key. |
| 409 with unchanged TMS read-back | One POST, no further submission. |
| Successful write with lost response | One verified effect after duplicate confirmation. |
| 500 before commit | Two attempts using the same key and identical payload, one effect. |
| 429 with Retry-After | The simulated clock advanced through the pause. |
| Objection while the write outcome was unknown | Only read-back after the objection, including after restart. Both already-applied and unapplied scenarios passed. |
| STOP with temporary TMS failure | Contact stayed blocked and the engine retried sync using the original key. |
| Two shipments for one customer | STOP blocked the second shipment while another tenant stayed independent. |

A confirmed remote booking cannot be reversed through this sandbox. After an uncertain response, the app reports what it can verify and stops resubmitting on a new customer turn. Server-side contact matching requires a phone in the NDR. Contact-specific suppression tags are kept independently of the 24-hour conversation expiry. The Render release includes a scheduler that runs while the service is awake.

## Public deployment verification

Version 5 was published on 23 December 2026 at the existing URL. Nine public browser-chat API scenarios passed, including a payment problem, a cancellation question, unavailable slots in Hinglish and Tamil, contact-preference distinctions, Hindi and Tamil opt-out silence and a corrected booking. Three first replies used Gemini and six used the local path.

Using the two public evaluation hooks with a fresh TMS sandbox tenant, read-back verified exactly one reattempt and one return despite duplicate confirmations, plus one opt-out after “No thanks, STOP”. The next customer message received no reply. The 422 rejection, lost responses and shared-contact tests were injected locally in the packaged implementation.

## Repeat locally

Follow the README for Node and configuration. Run npm test and use the pilot JSONL path with the benchmark. The following local command requires no secrets and makes no network calls.

```sh
node scripts/benchmark.ts ../sample_conversations.jsonl ../private-results local safety-offline --review
```

The previous 360-row report remains in benchmark.md for comparison. Private Gemini response caches, customer data and credentials are excluded from the download.

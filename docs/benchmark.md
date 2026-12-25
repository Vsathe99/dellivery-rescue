# Dellivery conversation benchmark

*Historical benchmark on the preceding version. See the [current Docker walkthrough](live-inbox.md) to evaluate this release.*

23 December 2026 · Gemini 3.1 Flash-Lite · synthetic shipments · four languages

## Results

| Suite | Original with Gemini | Fixed with Gemini | Fixed offline |
|---|---:|---:|---:|
| Pilot | 296/300 | 300/300 | 300/300 |
| Adversarial | 47/60 | 60/60 | 60/60 |
| Total | 343/360 | 360/360 | 360/360 |

| Language | Pilot | Adversarial | Used model decisions | Passed |
|---|---:|---:|---:|---:|
| English | 94 | 49 | 85 | 143 |
| Hinglish | 88 | 2 | 52 | 90 |
| Hindi | 69 | 5 | 44 | 74 |
| Tamil | 49 | 4 | 32 | 53 |

## What failed

- Six unavailable or uncertain delivery times across four languages led to rescheduling after a generic yes. The engine clears the rejected preference and asks for a new time.
- Four cancellation questions, retractions or quotes could lead to a return. Two payment inquiries or debit reports could initiate prepaid conversion. The engine now answers or clarifies first and revokes pending proposals.
- Four phone-shopping messages were mistaken for courier inquiries. The engine redirects them to delivery support.
- A replacement time after a price question was lost when Gemini classified it as multiple requests. The engine keeps the day and presents the replacement slot for new consent.

## How to interpret the score

The engine handled 639 customer turns in 360 isolated cases, including 21 no-reply simulations. A fixed test clock began on Tuesday 22 December 2026 at 10 am IST. A local TMS double recorded and verified shipment effects. No pilot shipment was changed in the hosted TMS.

Gemini contributed to 177 pilot and 36 adversarial conversations. The 225 model inputs collapsed to 130 distinct masked requests in the final replay. Identical requests reused decisions. The other 147 conversations followed local rules, including address collection, opt-out and no-reply paths. No gold labels were supplied to Gemini. Up to 15 independent masked inputs shared a request. Both builds used a common response cache for comparison. The live app sends individual requests and fresh answers can vary.

Grading checks the expected outcome, language state, safety events, timing, slot and address fields where relevant. The harness checks opt-out silence, reminder count, consent, effects and verified writes. It includes a limited phrase check for prohibited promises. This score does not measure response fluency, real rescue rates or all unseen inputs. Challenges are intentionally weighted toward English.

## Live checks after release

The earlier public demo handled five safety checks in English, Hindi and Tamil without a proposal or write, even after a follow-up yes. Four replies used Gemini and one used the local path. In a separate live chat, switching evening to morning after a price question preserved the day. Two confirmations resulted in a single verified morning booking in the demo timeline.

The public evaluation hooks used an isolated hosted TMS sandbox tenant. Read-back showed exactly one reattempt, one return and one opt-out across three shipments. The reschedule and return each received duplicate confirmations. This smoke test did not force a lost HTTP response.

## Independent trace review

Gemini reviewed 360 anonymized event sequences with no text, shipment details or answer key. It flagged 89 sequences. The review supplied indices without reasons. Checking those rows against the recorded events gave the following results.

| Flagged rows | What happened |
|---:|---|
| 76 | No shipment change. Includes nine no-reply cases with one reminder each. |
| 5 | STOP triggered one opt-out each and all subsequent messages received silence. |
| 8 | Four reschedules, three returns and one payment-mode switch. Each followed a matching offer and explicit confirmation. No repeated write occurred. |

All 89 passed the consent and outcome checks. The generative reviewer produced too many false positives to serve as a release gate. The deterministic event checks are the basis of the score.

Benchmark and review together used 21 API attempts, including 3 timed-out attempts. The run used the confirmed free project, a 24-attempt rolling cap and no paid fallback. This count excludes separate checks of the public demo.

See [results.csv](results.csv) for the individual outcomes. Each event sequence separates turns with a vertical bar. The first field of a turn is its input class. Later fields describe the offer, write or silence. Dates and slots refer to the simulated clock. The README documents how to run the benchmark and review again.

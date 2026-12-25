# Dellivery | Five-day NDR rescue pilot

**Decision for Friday.** Can customers resolve a failed delivery in their language without a call or manual intervention?

## Who needs what

A customer needs a quick way to receive or decline a parcel in their own language. A courier needs one accurate instruction on the next run. Fatima’s 40-person Gurugram desk needs to see exceptions, audit outcomes and trust the shipment history. Ritu and participating brands need fewer returns, an honest cost per recovery and evidence about preventable failures.

Today about 18% of COD orders fail on the first attempt. The desk calls from a spreadsheet, reaches about 35% and often gets through after the return process has started. A return costs ₹150–200 in freight. First-attempt failure, contact and return rates have different denominators.

## What the pack changes

Of 2,000 COD reports, 757 are unreachable, 462 address issues, 270 future-delivery requests, 266 refusals and 245 cash unavailable. These are reports from ten brands, not a representative sample of all orders or 2,000 brands. There are 1,015 second attempts. A new report must never inherit consent for a previous attempt. For 613 missing language preferences, follow the language of the incoming message. Never assume a language from a name or city.

## Two entry points for the pilot

- A customer opens one chat. The server matches the sender to a private sample account. A greeting gets a short introduction to the matched shipment. A clear request goes straight to the relevant question or answer. A typed phone number never grants access.
- Confirm the proposed change, validate the pincode for address changes, write once to the transport system and reconcile uncertain writes. Record optional reasons separately from courier reports. STOP takes precedence over pending changes.
- The public chat simulates one parcel per account. The operations inbox polls a separate synthetic TMS tenant and queues an opener per eligible NDR. After 30 minutes of silence, queue one reminder. End follow-up after another hour without initiating a return. The evaluator uses its own key. Operations can monitor cases and open the test customer view. The AI-only scope excludes staff takeover.
- Exclude production outbound campaigns, payment collection, compensation, delivery guarantees and automated voice. A queued web message does not establish contact. A production channel requires verified sender identity, consent, restricted records and a safe path for unresolved cases.

## Scorecard

| Measure | Definition and decision |
|---|---|
| Outreach | Report unique customers who start a chat per eligible NDR. Track time to first answer, opt-outs, unmatched senders and unanswered questions separately. |
| RTO | Confirm the client’s baseline cohort. Proposed denominator is all matured pilot COD shipments. Compare final returns in that cohort with 31% baseline and the four-week target below 24%. Show NDR-only returns separately. |
| Re-attempt success | Shipments delivered on the agreed next attempt divided by completed re-attempts. Four-week target above 70%. Show outstanding attempts separately. |
| Time to resolve | Median from failed attempt to verified resolution, below two hours. Include confirmed returns, split by outcome, and show unresolved age and p90. |
| Economics | Total pilot channel, model, hosting and desk costs divided by verified deliveries after intervention. Explain anything above ₹10. Show pending recoveries separately. |
| Safety | Zero duplicate bookings, unsupported promises, PII leaks and messages after opt-out. Audit incorrect changes and missed STOPs daily. |

## Week one and launch risks

Start in shadow mode with a small brand cohort. Review disagreements with the desk before enabling writes. Compare assigned treatment with a contemporaneous usual-care group, split by reason, brand, language and attempt. Keep unreachable cases in the assigned group. Track unsupported requests, corrections, pincode rejection, failed sends, lost responses and blocked retries daily. Stop automated writes on a duplicate or wrong booking. Freeze outbound on a suppression failure. Use real final delivery and return events before claiming uplift or savings.

Confirm with ops the slot cutoffs, approved reminder hours, proof of identity, district transfer policy, data retention and source of final delivery outcomes. The sandbox alone cannot establish real impact.

*Evidence — [pilot pack v1.1](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip), client brief, kickoff transcript, event counts and [TMS sandbox](https://d2fx6o52qv8n2b.cloudfront.net/).*


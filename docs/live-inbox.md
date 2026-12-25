# Judge walkthrough

Open the **root of the deployed site**. No sign-in, phone number or API key is required for this walkthrough. Use fictional details only. A free instance may need about a minute to wake up.

![Demo entry page](judge-home.png)

## One-minute live test

1. Choose **Start sandbox chat**. The app requests a fresh synthetic shipment from the hosted hackathon TMS. When creation is busy it can use an available imported case. Keep the same browser open.
2. Ask for **tomorrow evening** in English, Hindi, Hinglish or Tamil. If that day is unavailable, choose a date offered by the assistant. Check the date and slot before confirming.
3. Select **Yes**. Check the response for the verified result. If the TMS is temporarily unavailable, the agent may report pending verification.
4. Select **Operations** at the top of the chat. It opens the same shipment in a new tab. On a phone tap **Timeline**. Look for **Slot booked** and **TMS change verified**. Use **Full log** to inspect more detail.
5. Return to the home page in the original tab and select **Resume chat** to revisit that shipment. Start a new case to try another path.

![Example verified sandbox booking](verified-ops.png)

## Additional checks

| Scenario | What to inspect |
| --- | --- |
| Change of mind | Before confirming a slot, ask a question or decline. A later “yes” alone must not book a withdrawn proposal. |
| Refusal | Give a reason such as “It’s too expensive, I want to return it.” Confirm the return. Look under Return insights for customer-reported reasons. |
| STOP | Send STOP before confirming. Check the opt-out timeline and cancellation of follow-up. |
| Double confirmation | Confirm a change twice. Look for a single verified action. |
| No response | Leave a newly created case unanswered. One reminder is queued after 30 minutes. Follow-up ends after a further hour of silence. The web service needs to be awake to run on time. |
| Sandbox unavailable | Use the private simulation at /demo. Its corresponding dashboard is /ops?source=web. Changes in that mode are simulated. |

The shared dashboard is for synthetic data. It masks shipment identifiers. A visitor who opens a customer chat reserves the conversation for their browser. Sharing a chat link does not transfer ownership. Share the site root with other judges. The automated evaluation API uses a separate tenant provided with each start request, so those conversations cannot be read from the public dashboard.

The live count measures queued web outreach, not read receipts. A re-attempt is a booking. Confirm delivery before claiming actual savings. The pilot does not send WhatsApp, Telegram, voice or SMS messages.

# Dellivery · AI delivery rescue

**[Start the live demo](https://dellivery-rescue-hh0z.onrender.com/)** · [Operations dashboard](https://dellivery-rescue-hh0z.onrender.com/ops) · [Practice chat](https://dellivery-rescue-hh0z.onrender.com/demo)

No login is needed. The free server can take about a minute to wake up. For automated judging, use `https://dellivery-rescue-hh0z.onrender.com` as the base URL. The pilot database is scheduled to expire on 24 January 2027.

Customers can resolve a missed cash-on-delivery shipment in English, Hindi, Hinglish or Tamil. The AI assistant reads the failed attempt, collects a correction, asks for confirmation and verifies the result in the hackathon TMS. Operations can review the timeline and analyze return reasons. Use synthetic information only.

**[Deploy on Render](docs/render.md)** · [Judge walkthrough](docs/live-inbox.md) · [Discovery](docs/discovery.md) · [Safety results](docs/safety-validation.md)

## How to evaluate

Share the root URL that Render assigns the web service. Open it once before a live demo to let the service wake up. Judges need no account, API key or local installation for the browser walkthrough.

1. Click **Start sandbox chat**. Use fictional details. Send “Tomorrow evening” or “कल शाम”.
2. Review the proposed date and time. Confirm with **Yes**. The app verifies the write against a synthetic shipment in the hosted TMS.
3. Click **Operations** in that chat. It opens the matching shipment in the same browser. On mobile tap **Timeline**. Look for the verified outcome. Switch to **Return insights** for analytics.
4. Try **STOP** in another chat. Check the opt-out event and cancelled reminder. Use **Practice chat** for an isolated simulation when the sandbox is busy.

| Path | Purpose |
| --- | --- |
| `/` | Public judge entry point |
| `/demo` | Private practice chat with a simulated TMS |
| `/ops` | Live shared sandbox queue, masked summaries and browser-bound chats |
| `/ops?source=web` | This browser’s practice sessions |
| `/health` | Readiness, evaluation flag and whether a Gemini key is present |

## Docker Compose

Use Node 24.13+ to generate local secrets and Docker Desktop with Linux containers. The first two commands start the app and Postgres. The final command runs isolated integration tests.

```sh
node scripts/init-env.mjs
docker compose up --build -d --wait
docker compose run --build --rm verify
```

Open [localhost on port 10000](http://127.0.0.1:10000). The server provisions a new synthetic sandbox tenant and imports cases in the background. Set `LOCAL_PORT` in .env to change the host port. Use `docker compose down` to stop services while retaining the database volume. Keep .env private and preserve both secrets across restarts. For a fully offline practice environment set `PILOT_ENABLED=false` and leave the Gemini key empty. Use /demo in this mode.

## Architecture

- The Docker build compiles the TypeScript engine, embeds browser assets, and runs offline tests. The final image runs as the unprivileged Node user. The Node server in `server/index.mjs` handles HTTP, automatic ingestion and reminders. Render supplies PORT and terminates HTTPS.
- `server/postgres.mjs` applies ordered migrations, adapts the worker’s prepared statements, runs transactional batches and serializes quota admissions. The database stores encrypted session records and TMS credentials as well as masked inbox projections. Keep RESCUE_SECRET stable.
- `src/feed.js` polls paginated NDRs under a database lease and tracks each event once. It queues a reminder after 30 minutes of silence, then ends follow-up after another hour without returning the order. It resumes overdue work when the app starts. Free Render instances can sleep and delay reminders.
- `src/engine.ts` controls consent and write-back. Gemini is optional and can suggest intent from filtered context. It receives no TMS credentials or write tools. The local engine validates proposed actions. STOP overrides pending proposals. Unconfirmed changes stay pending or are retired. Lost responses trigger read-back reconciliation.
- This is an AI-only pilot with a public synthetic dashboard. It excludes human takeover, production customer authentication, real WhatsApp delivery, voice, collection of payments and refund promises.

## Automated evaluation

Render enables both original endpoints. Send JSON over HTTPS. The first call uses the evaluator’s own sandbox shipment and tenant key. Keep keys out of URLs, source files and logs.

```http
POST /api/eval/conversations
Content-Type: application/json

{"awb":"<sandbox-awb>","tms_api_key":"<private-sandbox-key>"}
```

The response contains `conversation_id` and `messages`, each with a `text` field.

```http
POST /api/eval/conversations/{id}/messages
Content-Type: application/json

{"text":"Tomorrow evening"}
```

Use the returned ID. Send confirmation as a separate message and check the TMS for the verified action. Each request returns the agent's messages after handling that turn. Evaluation traffic is kept separate from the public inbox.

## Test commands

```sh
npm ci
npm run build
npm run validate
npm test
node tests/volume.mjs
node scripts/benchmark.ts ../sample_conversations.jsonl ../private-results local offline --review
```

The last command uses the [pilot pack](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797841775583-dellivery_pack_v1.1.zip) supplied separately. Keep it and all results outside the public repository. The benchmark covers 300 supplied samples and 96 additional cases. For a quick local simulation, `npm start` runs the development adapter with volatile SQLite at http://127.0.0.1:8843/demo. Use Docker for the full scheduler and database.

After deployment, run `node tests/sandbox.mjs https://YOUR-SERVICE.onrender.com` with your actual URL, without a trailing slash. This creates a separate sandbox tenant and checks exactly one re-attempt, return and opt-out with the live TMS. It uses external sandbox quota. If configured, Gemini may also use quota. The Docker build and Postgres test service use synthetic test doubles.

See [benchmark methodology](docs/benchmark.md) and [consent and failure recovery](docs/safety-validation.md) for historical evaluation evidence.

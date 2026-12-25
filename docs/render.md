# Deploy Dellivery on Render

This release uses one Docker web service and one Render Postgres database in Singapore. Both resources explicitly request the Free plan in [render.yaml](../render.yaml). The scheduler runs inside the app. There is no separate worker, cron job, paid messaging provider or laptop process to start.

## Before creating the database

Render’s [free plan](https://render.com/docs/free) can sleep after 15 minutes of inactivity and take about a minute to wake up. Local files are ephemeral. Free Postgres expires **30 days after creation**. Schedule deployment so it covers judging. If an existing free database prevents creation, stop at the preview and review your workspace. Never replace a database you still need. Check the plan, billing settings and remaining bandwidth and build allowances. A workspace with a payment method can incur overage charges. Keep paid overages disabled where available and avoid using a workspace with paid billing for a zero-budget pilot.

## 1. Publish a clean GitHub repository

Create a new **public** GitHub repository after the hackathon brief unlock, as required by the brief. Leave the repository empty. Extract the provided ZIP and use the folder containing Dockerfile and render.yaml as the repository root. Upload its contents, including .dockerignore and .gitignore. GitHub Desktop or the following commands preserve hidden files. Replace the example GitHub URL with your actual new repository.

```sh
git init -b main
git add .
git status --short
git commit -m "Containerize Dellivery rescue, TMS inbox and evaluation routes"
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git push -u origin main
```

Before committing, verify no .env, secret files, customer samples, database files or private benchmark caches are staged. .env.example contains blank settings. Never upload the parent workspace or an unextracted ZIP.

## 2. Create the Blueprint

1. Open [Render Dashboard](https://dashboard.render.com/) and choose **New → Blueprint**. Connect GitHub and select the new repository and its main branch.
2. Use the root [render.yaml](../render.yaml). Check that the preview lists **one Free web service and one Free Postgres database**. If Render shows a paid plan, stop before applying. If another resource already uses either name, rename it in render.yaml and update the database reference too.
3. Deploy the Blueprint. Render builds the Dockerfile and supplies PORT, DATABASE_URL and a randomly generated RESCUE_SECRET. The app applies migrations and creates a dedicated synthetic TMS tenant on first launch. The previous demo and laptop database stay separate. No TMS credentials or signing key are needed for the dashboard.
4. Select the web service. Copy its actual HTTPS URL ending in .onrender.com. Open /health and verify status is ok and both eval and ready are true. The background import may take several minutes. The dashboard can create a case as soon as its tenant is ready.
5. Optional Gemini support uses your existing free-tier project. In the web service's **Environment** settings, add GEMINI_API_KEY as a secret and save with a redeploy. Confirm geminiConfigured is true on /health. That flag checks presence only. Verify a model-assisted turn separately. Leave the key empty to use local intent handling without any model usage. Only use a project without billing. Application limits cannot verify your provider’s billing status.
6. Preserve RESCUE_SECRET across deploys. It protects existing sessions and the encrypted TMS key. The Blueprint disables automatic service deploys to conserve build minutes. For later code changes deploy the latest commit manually. If you change render.yaml, review and sync the Blueprint as well.

See Render’s [Blueprint reference](https://render.com/docs/blueprint-spec), [Docker guide](https://render.com/docs/docker) and [web service guide](https://render.com/docs/web-services).

## 3. Test and submit

- Visit the root in a fresh browser. Follow the [judge walkthrough](live-inbox.md). Use the same browser for customer and operations views. Only synthetic data belongs in this public demo.
- Open the service shortly before a scheduled demo or automated test so it can finish waking up. Automatic reminders can be late while the web instance sleeps. The next startup processes overdue work. A 24/7 timer is outside this free deployment.
- With Node 24.13+ and the source folder open, optionally run `node tests/sandbox.mjs https://YOUR-SERVICE.onrender.com`. Replace the URL with the actual origin, without a trailing slash. This writes synthetic cases in a separate tenant. The script checks a re-attempt, a return and an opt-out, including repeated confirmations.
- Submit **the public GitHub URL** and **the HTTPS web service root**. Give automated graders that same base URL. Do not submit a private shipment URL, the Render management dashboard or a database connection string.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Build never sees the Dockerfile | Put Dockerfile, render.yaml and package-lock.json at repository root. |
| Database connection failure | Verify the free database is active in the same region, the internal connection reference resolves and the database has not expired. |
| Chat cannot resume | Allow cookies and reopen from the same browser. Private chat links cannot transfer ownership. Check that RESCUE_SECRET stayed unchanged. |
| Sandbox sync paused | Wait for the automatic retry. The TMS limits requests, and the importer reserves capacity for customer actions. Practice chat remains available. |
| Model unavailable | Check the key and free quota. The local engine can complete structured actions without Gemini. |

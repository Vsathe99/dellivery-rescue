import { advise } from "../src/gemini.ts";
const key = process.env.GEMINI_API_KEY;
if (!key) {
  console.error("Missing GEMINI_API_KEY in .env");
  process.exit(1);
}
const result = await advise(
  { key, reserve: async () => true, timeout: 12000 },
  { lang: "en", phase: "collect", reason: "CUSTOMER_NOT_REACHABLE", draft: {} },
  "My package has not arrived yet. Where is it?",
);
console.log("Gemini API check", result.status);
if (!result.plan) process.exitCode = 1;

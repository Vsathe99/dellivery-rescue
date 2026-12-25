import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
const file = new URL("../.env", import.meta.url);
if (existsSync(file)) {
  console.log("Kept existing .env. Check .env.example for required settings.");
} else {
  const secret = () => randomBytes(32).toString("hex");
  writeFileSync(
    file,
    "POSTGRES_PASSWORD=" +
      secret() +
      "\nRESCUE_SECRET=" +
      secret() +
      "\nGEMINI_API_KEY=\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log("Created local .env for Docker Compose. Keep this file private.");
}

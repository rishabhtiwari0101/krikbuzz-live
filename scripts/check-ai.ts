import "dotenv/config";
import { providers } from "../server/providers";
const env = process.env;
const names = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_BACKUP_API_TOKEN",
  "GROQ_API_KEY",
  "GEMINI_API_KEY",
  "OPENROUTER_API_KEY",
];
let checked = 0;
for (const name of names) {
  if (!env[name]?.trim()) continue;
  const config = { ...env };
  for (const other of names) if (other !== name) delete config[other];
  const pool = providers(config);
  if (!pool.enabled) {
    console.warn(name, "missing associated account ID");
    process.exitCode = 1;
    continue;
  }
  checked++;
  const reply = await pool.model(
    "chat",
    'Classify a cricket chat as ALLOW or BLOCK. Return only the label. Data "What a great catch!"',
    (v) => /^ALLOW\.?$/i.test(v),
  );
  const [status] = pool.status().providers;
  console.log(
    status.name,
    reply
      ? "verified"
      : status.reason || "budget unavailable or unexpected response",
  );
  if (!reply) process.exitCode = 1;
}
if (!checked) {
  console.warn("No AI credentials configured");
  process.exitCode = 1;
}
if (checked === 1)
  console.warn(
    "Only one provider configured. Live backup verification pending.",
  );

import fs from "node:fs";
import * as webpush from "web-push";
import { parse } from "dotenv";
const content = fs.existsSync(".env") ? fs.readFileSync(".env", "utf8") : "";
const settings = parse(content);
if (settings.VAPID_PUBLIC_KEY || settings.VAPID_PRIVATE_KEY)
  throw Error(
    "Push keys already configured. Refusing to change existing subscriptions.",
  );
const keys = webpush.generateVAPIDKeys();
fs.writeFileSync(
  ".env",
  content.replace(/^VAPID_(PUBLIC|PRIVATE)_KEY=.*$/gm, "") +
    "\nVAPID_PUBLIC_KEY=" +
    keys.publicKey +
    "\nVAPID_PRIVATE_KEY=" +
    keys.privateKey +
    "\n",
  { mode: 0o600 },
);
console.log("Push keys saved to ignored .env");

import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1380, height: 960 },
  });
  // Exercise the microphone callback without recording a real user.
  await context.addInitScript(() => {
    window.SpeechRecognition = class {
      start() {
        this.onresult({
          results: [[{ transcript: "Top scorer by match currently" }]],
        });
        this.onend();
      }
      abort() {}
    };
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(e));
  await page.goto(process.env.BROWSER_URL || "http://localhost:3000");
  await page.locator(".badge.on").waitFor();
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.getRegistration())?.active,
    undefined,
    { timeout: 10000 },
  );
  await page.screenshot({ path: ".browser/desktop.png" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({ path: ".browser/mobile.png" });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= 360),
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.screenshot({ path: ".browser/login.png" });
  await page.getByText("New here?", { exact: false }).click();
  await page.getByPlaceholder("Display name").fill("Tester");
  await page
    .getByPlaceholder("Email")
    .fill("tester" + Date.now() + "@example.org");
  await page.getByPlaceholder("Password", { exact: false }).fill("example123");
  await page.locator("dialog .primary").click();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await button("My account").click();
  await button("Add a passkey").click();
  await page
    .getByText("Passkey added.", { exact: false })
    .waitFor({ timeout: 7000 });
  await button("Sign out").click();
  await button("Sign in").click();
  await button("Sign in with a passkey").click();
  await button("My account").waitFor({ timeout: 7000 });
  await page
    .getByRole("button", { name: "Fan chat", exact: true })
    .first()
    .click();
  await page.getByLabel("Message").fill("Nice innings!");
  await page.getByLabel("Send").click();
  await page.getByText("Nice innings!", { exact: false }).waitFor();
  await page
    .getByRole("button", { name: "Ask the match", exact: true })
    .click();
  await page.getByLabel("Question").fill("What is the score?");
  await page.getByLabel("Send").click();
  await page.locator(".answer").waitFor();
  const response = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/matches/demo/ask") &&
      r.request().postDataJSON()?.question === "Top scorer by match currently",
  );
  await page.getByRole("button", { name: "Ask by voice" }).click();
  assert.equal((await response).status(), 200);
  await page.locator(".answer").filter({ hasText: "the match" }).waitFor();
  assert.equal(
    (await page.locator("body").innerText()).split(
      "Top scorer by match currently",
    ).length - 1,
    1,
  );
  await page.getByRole("button", { name: "Read aloud" }).waitFor();

  await page.getByRole("button", { name: "Night mode" }).click();
  await page.screenshot({ path: ".browser/night.png" });
  await page.getByRole("button", { name: "Day mode" }).click();
  await page.getByRole("button", { name: "Scorecard", exact: true }).click();
  await page.locator("table").first().waitFor();
  assert.equal(await page.locator("table").count(), 2);
  await page.screenshot({ path: ".browser/scorecard.png" });
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page
    .getByText("Saved score", { exact: false })
    .waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "Scorecard", exact: true }).click();
  await page.locator("table").first().waitFor();
  await context.setOffline(false);
  await page.locator(".badge.on").waitFor();
  console.log(
    "Desktop, mobile, signup, passkeys, logout, chat, ask, offline refresh and reconnect passed",
  );
} finally {
  await browser.close();
}

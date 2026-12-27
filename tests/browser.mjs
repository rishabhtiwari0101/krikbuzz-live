import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const context = await browser.newContext({
    viewport: { width: 1380, height: 960 },
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(e));
  await page.goto("http://localhost:3000");
  await page.locator(".badge.on").waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await page.screenshot({ path: ".browser/desktop.png" });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({ path: ".browser/mobile.png" });
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= 360),
  );
  await page.locator("header button").click();
  await page.getByText("New here?", { exact: false }).click();
  await page.getByPlaceholder("Display name").fill("Tester");
  await page
    .getByPlaceholder("Email")
    .fill("tester" + Date.now() + "@example.org");
  await page.getByPlaceholder("Password", { exact: false }).fill("example123");
  await page.locator("dialog .primary").click();
  await page.getByText("Tester").first().waitFor();
  await page.getByText("Fan chat", { exact: true }).first().click();
  await page.getByLabel("Message").fill("Nice innings!");
  await page.getByLabel("Send").click();
  await page.getByText("Nice innings!", { exact: false }).waitFor();
  await page.getByText("Ask AI", { exact: true }).click();
  await page.getByLabel("Question").fill("What is the score?");
  await page.getByLabel("Send").click();
  await page.locator(".answer").waitFor();
  await context.setOffline(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page
    .getByText("Saved score", { exact: false })
    .waitFor({ timeout: 10000 });
  await context.setOffline(false);
  await page.locator(".badge.on").waitFor();
  console.log(
    "Desktop, mobile, signup, chat, ask, offline refresh and reconnect passed",
  );
} finally {
  await browser.close();
}

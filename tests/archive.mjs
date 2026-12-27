import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { createApp } from "../server/app.ts";
import { once } from "node:events";
const app = await createApp(true);
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  for (let i = 0; i < 60; i++) await app.tick("1");
  for (let i = 0; i < 20; i++) await app.tick("W");
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  page.setDefaultTimeout(6000);
  await page.goto("http://localhost:" + app.server.address().port);
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Earlier balls");
  await page.getByText("Balls #39 to #68").waitFor();
  await app.tick("6");
  await click("Earlier balls");
  await page.getByText("Balls #9 to #38").waitFor();
  await click("Newer balls");
  await page.getByText("Balls #39 to #68").waitFor();
  await click("Back to live");
  await click("Rankings");
  await click("Previous match");
  await page.getByText("Final #1").waitFor();
  await page.getByText("No scored predictions for this match.").waitFor();
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= 360),
  );
  await click("Live");
  await page.getByText("Live #2").waitFor();
  console.log(
    "Mobile history, stable paging during a new ball, archived standings and return to live passed.",
  );
} finally {
  await browser.close();
  await app.close();
}

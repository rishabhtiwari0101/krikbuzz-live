import { test, expect, vi, afterEach } from "vitest";
import { ai } from "../server/ai";
import { deliver, initial } from "../shared/cricket";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test("validates provider output, caches commentary, refuses unrelated stats and fails closed", async () => {
  for (const k of [
    "GROQ_API_KEY",
    "GEMINI_API_KEY",
    "OPENROUTER_API_KEY",
    "CLOUDFLARE_BACKUP_API_TOKEN",
  ])
    vi.stubEnv(k, undefined);
  vi.stubEnv("FRESH_COMMENTARY", "false");
  vi.stubEnv("CLOUDFLARE_API_TOKEN", "test");
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "test");
  const results = ["{bat} scores four!", "BLOCK", "ALLOW", "top", "score"];
  const mock = vi.fn(async () =>
    Response.json({
      result: { choices: [{ message: { content: results.shift() } }] },
    }),
  );
  vi.stubGlobal("fetch", mock);
  const query = vi.fn(async () => []);
  const bot = await ai(query, false);
  const { event, next } = deliver(initial(), "4");
  expect(await bot.commentary(event)).toBe("A. Sharma scores four!");
  expect(query).toHaveBeenCalledTimes(2);
  expect(await bot.commentary(event)).toBe("A. Sharma scores four!");
  expect(await bot.moderate("unsafe content")).toBe(false);
  expect(await bot.moderate("great game")).toBe(true);
  expect(
    await bot.ask(next, "Can you tell me the top scorer please?"),
  ).toContain("4 runs");
  expect(await bot.ask(next, "What is the score?")).toContain("4/0");
  expect(await bot.ask(next, "Predict a score for tomorrow")).toContain(
    "can't answer",
  );
  expect(await bot.moderate("test")).toBeNull();
});

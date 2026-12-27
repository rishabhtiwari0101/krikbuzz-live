import { test, expect, vi, afterEach } from "vitest";
import { providers } from "../server/providers";
import { ai } from "../server/ai";
import { deliver, initial } from "../shared/cricket";
const config = {
  CLOUDFLARE_API_TOKEN: "first-secret",
  CLOUDFLARE_ACCOUNT_ID: "account1",
  CLOUDFLARE_BACKUP_API_TOKEN: "standby-secret",
  CLOUDFLARE_BACKUP_ACCOUNT_ID: "account2",
  GROQ_API_KEY: "second-secret",
  GEMINI_API_KEY: "third-secret",
  OPENROUTER_API_KEY: "fourth-secret",
};
const reply = (content: string) =>
  Response.json({ choices: [{ message: { content } }] });
const rateLimited = () =>
  new Response(null, { status: 429, headers: { "Retry-After": "60" } });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
test("respects Retry-After, skips same-provider standby for quotas, and recovers", async () => {
  vi.useFakeTimers();
  const mock = vi
    .fn()
    .mockResolvedValueOnce(rateLimited())
    .mockResolvedValueOnce(reply("ALLOW"))
    .mockResolvedValueOnce(reply("BLOCK"))
    .mockResolvedValueOnce(Response.json({ result: { response: "ALLOW" } }));
  vi.stubGlobal("fetch", mock);
  const pool = providers(config);
  expect(await pool.model("chat", "hi")).toBe("ALLOW");
  expect(await pool.model("chat", "abuse")).toBe("BLOCK");
  expect(mock.mock.calls.map((call) => new URL(call[0]).hostname)).toEqual([
    "api.cloudflare.com",
    "api.groq.com",
    "api.groq.com",
  ]);
  expect(pool.status().providers[0].cooldownSeconds).toBe(60);
  expect(JSON.stringify(pool.status())).not.toContain("secret");
  vi.advanceTimersByTime(61000);
  expect(await pool.model("chat", "hi")).toBe("ALLOW");
  expect(pool.status().lastSuccess).toBe("cloudflare");
});
test("outages can use a configured Cloudflare standby", async () => {
  const mock = vi
    .fn()
    .mockRejectedValueOnce(Error("offline"))
    .mockResolvedValueOnce(Response.json({ result: { response: "score" } }));
  vi.stubGlobal("fetch", mock);
  const pool = providers(config);
  expect(await pool.model("ask", "question")).toBe("score");
  expect(mock.mock.calls[1][0]).toContain("account2");
  expect(mock.mock.calls[1][1].headers.Authorization).toBe(
    "Bearer standby-secret",
  );
});
test("skips exhausted budgets, invalid keys and malformed completions", async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(reply("junk"))
    .mockResolvedValueOnce(reply("top"));
  vi.stubGlobal("fetch", mock);
  const pool = providers({ ...config, AI_DAILY_NEURON_BUDGET: "0" });
  expect(await pool.model("ask", "question", (s) => s === "top")).toBe("top");
  expect(mock.mock.calls.map((call) => new URL(call[0]).hostname)).toEqual([
    "api.groq.com",
    "generativelanguage.googleapis.com",
    "openrouter.ai",
  ]);
  expect(JSON.parse(mock.mock.calls[2][1].body).model).toBe("openrouter/free");
});
test("never shops a safety refusal or an explicit block to another provider", async () => {
  const mock = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ choices: [{ finish_reason: "content_filter" }] }),
    )
    .mockResolvedValueOnce(reply("BLOCK"));
  vi.stubGlobal("fetch", mock);
  const pool = providers(config);
  expect(await pool.model("chat", "test")).toBe("");
  expect(await pool.model("chat", "test")).toBe("BLOCK");
  expect(mock).toHaveBeenCalledTimes(2);
});
test("cached intents use fresh stats, invalid commentary is discarded, moderation fails closed", async () => {
  for (const [k, v] of Object.entries(config)) vi.stubEnv(k, v);
  const mock = vi
    .fn()
    .mockResolvedValueOnce(rateLimited())
    .mockResolvedValueOnce(reply("top"))
    .mockResolvedValueOnce(reply("{bat} takes 99 runs!"))
    .mockResolvedValueOnce(reply("{bat} scores four!"))
    .mockRejectedValue(Error("offline"));
  vi.stubGlobal("fetch", mock);
  const bot = await ai(async () => [], false);
  const first = deliver(initial(), "4");
  expect(await bot.ask(first.next, "Who is the top scorer?")).toContain(
    "4 runs",
  );
  expect(
    await bot.ask(deliver(first.next, "6").next, "Who is the top scorer?"),
  ).toContain("10 runs");
  expect(mock).toHaveBeenCalledTimes(2);
  expect(await bot.commentary(first.event)).toBe("A. Sharma scores four!");
  expect(await bot.moderate("test")).toBeNull();
  expect(await bot.ask(first.next, "How many sixes?")).toContain("0 sixes");
});

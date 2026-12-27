import { test, expect, vi, afterEach } from "vitest";
import { generateVAPIDKeys, sendNotification } from "web-push";
import { randomBytes } from "node:crypto";
import { subscription, pushService, recap } from "../server/bonus";
import { deliver, initial } from "../shared/cricket";
import { ai } from "../server/ai";
vi.mock("web-push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("web-push")>()),
  sendNotification: vi.fn(),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
test("push fan-out only on wickets and discard expired endpoints", async () => {
  const keys = generateVAPIDKeys();
  vi.stubEnv("VAPID_PUBLIC_KEY", keys.publicKey);
  vi.stubEnv("VAPID_PRIVATE_KEY", keys.privateKey);
  const row = {
    endpoint: "https://fcm.googleapis.com/fcm/send/example",
    keys: {
      auth: randomBytes(16).toString("base64url"),
      p256dh: keys.publicKey,
    },
  };
  const q = vi.fn(async () => [row]);
  const sender = pushService(q, false);
  const deliverPush = vi.mocked(sendNotification);
  deliverPush.mockRejectedValueOnce({ statusCode: 410 });
  await sender.notify(deliver(initial(), "4").event);
  expect(deliverPush).not.toHaveBeenCalled();
  await sender.notify(deliver(initial(), "W").event);
  expect(deliverPush).toHaveBeenCalledTimes(1);
  const data = JSON.parse(String(deliverPush.mock.calls[0][1]));
  expect(data.title).toContain("IND 0/1");
  expect(q.mock.calls).toHaveLength(2);
  expect(
    subscription.safeParse({ ...row, endpoint: "https://localhost/push" })
      .success,
  ).toBe(false);
});
test("summary uses three model-selected stored facts, rejecting fabricated statistics", async () => {
  vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "test");
  vi.stubEnv("CLOUDFLARE_API_TOKEN", "test");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        result: { choices: [{ message: { content: "3,2,0" } }] },
      }),
    ),
  );
  const bot = await ai(async () => [], false);
  const s = deliver(initial(), "6").final;
  const report = await bot.summarize(s);
  expect(report.ai).toBe(true);
  expect(report.highlights).toHaveLength(3);
  expect(report.highlights[0]).toContain("36.00");
  expect(report.summary).toContain("Australia need 7");
  expect(recap(s, "999 not out").ai).toBe(false);
  expect(recap(s, "999 not out").highlights.join(" ")).not.toContain("999");
});

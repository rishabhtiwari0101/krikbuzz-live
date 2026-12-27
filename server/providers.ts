const shares = { comment: 0.4, chat: 0.3, ask: 0.25, summary: 0.05 };
type Task = keyof typeof shares;
type Name =
  "cloudflare" | "cloudflare-standby" | "groq" | "gemini" | "openrouter";
type Provider = {
  name: Name;
  token: string;
  url: string;
  options: Record<string, unknown>;
  limit: number;
  units: "neurons" | "requests";
};
const initialUsage = () => ({ comment: 0, chat: 0, ask: 0, summary: 0 });
function budget(value: string | undefined, defaultLimit: number) {
  if (!value?.trim()) return defaultLimit;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}
function configured(env: NodeJS.ProcessEnv) {
  const providers: Provider[] = [];
  const cloud = (
    id: string | undefined,
    key: string | undefined,
    name: Name,
  ) => {
    if (!id?.trim() || !key?.trim()) return;
    providers.push({
      name,
      token: key.trim(),
      url:
        "https://api.cloudflare.com/client/v4/accounts/" +
        encodeURIComponent(id.trim()) +
        "/ai/run/" +
        (env.AI_MODEL || "@cf/google/gemma-4-26b-a4b-it"),
      options: {
        chat_template_kwargs: { enable_thinking: false },
        reasoning_effort: "none",
      },
      limit: budget(env.AI_DAILY_NEURON_BUDGET, 10000),
      units: "neurons",
    });
  };
  cloud(env.CLOUDFLARE_ACCOUNT_ID, env.CLOUDFLARE_API_TOKEN, "cloudflare");
  if (
    env.CLOUDFLARE_BACKUP_ACCOUNT_ID !== env.CLOUDFLARE_ACCOUNT_ID &&
    env.CLOUDFLARE_BACKUP_API_TOKEN !== env.CLOUDFLARE_API_TOKEN
  )
    cloud(
      env.CLOUDFLARE_BACKUP_ACCOUNT_ID,
      env.CLOUDFLARE_BACKUP_API_TOKEN,
      "cloudflare-standby",
    );
  if (env.GROQ_API_KEY?.trim())
    providers.push({
      name: "groq",
      token: env.GROQ_API_KEY.trim(),
      url: "https://api.groq.com/openai/v1/chat/completions",
      options: {
        model: env.GROQ_MODEL || "qwen/qwen3.8-27b",
        reasoning_effort: "none",
      },
      limit: budget(env.GROQ_DAILY_REQUESTS, 90),
      units: "requests",
    });
  if (env.GEMINI_API_KEY?.trim())
    providers.push({
      name: "gemini",
      token: env.GEMINI_API_KEY.trim(),
      url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      options: {
        model: env.GEMINI_MODEL || "gemini-3.1-flash-lite",
        reasoning_effort: "minimal",
      },
      limit: budget(env.GEMINI_DAILY_REQUESTS, 40),
      units: "requests",
    });
  if (env.OPENROUTER_API_KEY?.trim())
    providers.push({
      name: "openrouter",
      token: env.OPENROUTER_API_KEY.trim(),
      url: "https://openrouter.ai/api/v1/chat/completions",
      options: { model: "openrouter/free" },
      limit: budget(env.OPENROUTER_DAILY_REQUESTS, 40),
      units: "requests",
    });
  return providers;
}
function retryMillis(header: string | null, defaultMs: number) {
  if (!header) return defaultMs;
  const ms = /^\d+(\.\d+)?$/.test(header)
    ? Number(header) * 1000
    : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.max(ms, 1000) : defaultMs;
}
export function providers(env: NodeJS.ProcessEnv) {
  const list = configured(env).map((config) => ({
    ...config,
    usage: initialUsage(),
    cooldown: 0,
    reason: "",
    successes: 0,
    attempts: 0,
    inFlight: 0,
  }));
  let day = "",
    lastSuccess: Name | null = null;
  function reset() {
    const today = new Date().toISOString().slice(0, 10);
    if (day === today) return;
    day = today;
    lastSuccess = null;
    for (const p of list) {
      p.usage = initialUsage();
      p.successes = 0;
      p.attempts = 0;
    }
  }
  async function model(
    task: Task,
    prompt: string,
    valid: (value: string) => boolean = () => true,
  ) {
    reset();
    const deadline = Date.now() + 7400;
    // A short burst should wait for a free slot instead of immediately
    // rejecting every message after the first five. Keep the original deadline.
    if (task === "chat" && list.length) {
      const start = Date.now();
      while (
        Date.now() - start < 4800 &&
        list.some((p) => p.inFlight >= 5) &&
        !list.some(
          (p) =>
            p.name !== "cloudflare-standby" &&
            p.inFlight < 5 &&
            p.cooldown <= Date.now() &&
            p.limit > 0,
        )
      )
        await new Promise((resolve) => setTimeout(resolve, 25));
    }
    const primary = list.find((p) => p.name === "cloudflare");
    for (const p of list) {
      const remaining = deadline - Date.now();
      if (remaining < 300) break;
      if (p.cooldown > Date.now() || p.inFlight >= 5) continue;
      // A second Cloudflare account is only an outage standby, never a quota retry.
      if (
        p.name === "cloudflare-standby" &&
        primary &&
        !(
          primary.cooldown > Date.now() &&
          ["auth", "outage"].includes(primary.reason)
        )
      )
        continue;
      const tokens = task === "comment" ? 64 : 16;
      const cost =
        p.units === "neurons"
          ? (Buffer.byteLength(prompt) + 100) * 0.009091 + tokens * 0.027273
          : 1;
      const cap = p.limit * shares[task];
      if (p.usage[task] + cost > cap) continue;
      p.usage[task] += cost;
      p.attempts++;
      p.inFlight++;
      const pause = (reason: string, duration: number) => {
        p.reason = reason;
        p.cooldown = Math.max(p.cooldown, Date.now() + duration);
      };
      try {
        const response = await fetch(p.url, {
          method: "POST",
          redirect: "error",
          headers: {
            Authorization: "Bearer " + p.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            ...p.options,
            messages: [{ role: "user", content: prompt }],
            max_tokens: p.units === "neurons" ? tokens : Math.max(128, tokens),
            temperature: task === "comment" ? 0.6 : 0,
          }),
          signal: AbortSignal.timeout(
            Math.min(remaining, list.length === 1 ? 5000 : 2800),
          ),
        });
        if (!response.ok) {
          const status = response.status;
          await response.body?.cancel().catch(() => {});
          const retry = response.headers.get("Retry-After");
          if (status === 429 || status === 402)
            pause("quota", retryMillis(retry, 300000));
          else if (status === 401 || status === 403) pause("auth", 600000);
          else if (status >= 500 || status === 408)
            pause("outage", retryMillis(retry, 30000));
          else pause("configuration", 300000);
          continue;
        }
        const body = (await response.json()) as {
          result?: Completion;
        } & Completion;
        const result = body.result || body;
        const choice = result.choices?.[0];
        // Do not route a safety refusal to another model to seek an approval.
        if (
          choice?.finish_reason === "content_filter" ||
          choice?.message?.refusal
        )
          return "";
        const content = choice?.message?.content ?? result.response;
        if (typeof content !== "string" || !content.trim()) {
          pause("empty response", 15000);
          continue;
        }
        const value = content.trim();
        if (!valid(value)) continue;
        p.successes++;
        lastSuccess = p.name;
        return value;
      } catch {
        pause("outage", 30000);
      } finally {
        p.inFlight--;
      }
    }
    return "";
  }
  function status() {
    reset();
    return {
      day,
      lastSuccess,
      providers: list.map((p) => ({
        name: p.name,
        units: p.units,
        dailyLimit: p.limit,
        estimatedUsage: { ...p.usage },
        attempts: p.attempts,
        successes: p.successes,
        cooldownSeconds: Math.max(
          0,
          Math.ceil((p.cooldown - Date.now()) / 1000),
        ),
        reason: p.cooldown > Date.now() ? p.reason : null,
      })),
    };
  }
  return { enabled: list.length > 0, model, status };
}
type Completion = {
  response?: string;
  choices?: {
    message?: { content?: string; refusal?: string };
    finish_reason?: string;
  }[];
};

import * as webpush from "web-push";
import { z } from "zod";
import { type Ball, type State, teams, overs, rate } from "../shared/cricket";
import type { Query } from "./db";

// Only browser push services can receive outbound requests.
const endpoint = z
  .url()
  .max(2000)
  .refine((s) => {
    if (!URL.canParse(s)) return false;
    const u = new URL(s);
    return (
      u.protocol === "https:" &&
      !u.port &&
      !u.username &&
      !u.password &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*web\.push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/.test(
        u.hostname,
      )
    );
  });
export const subscription = z.object({
  endpoint,
  keys: z.object({
    auth: z.string().regex(/^[\w-]{22}$/),
    p256dh: z.string().regex(/^[\w-]{87}$/),
  }),
});
export function pushService(q: Query, testing: boolean) {
  const {
    VAPID_PRIVATE_KEY: privateKey,
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_SUBJECT: subject,
  } = process.env;
  const vapidDetails =
    !testing && privateKey && publicKey
      ? {
          publicKey,
          privateKey,
          subject:
            subject ||
            "https://" +
              (process.env.RAILWAY_PUBLIC_DOMAIN || "localhost:3000"),
        }
      : undefined;
  async function notify(b: Ball) {
    if (!vapidDetails || !b.isWicket) return;
    const payload = JSON.stringify({
      title:
        "Wicket! " +
        teams[b.innings - 1] +
        " " +
        b.score.runs +
        "/" +
        b.score.wickets,
      body:
        b.bowler + " dismisses " + b.batter + " · " + b.score.overs + " overs",
      seq: b.seq,
    });
    const rows = await q(
      "SELECT endpoint,keys FROM push_subscriptions WHERE match='demo' AND refreshed_at>now()-interval '30 days'",
    );
    for (let i = 0; i < rows.length; i += 10) {
      await Promise.all(
        rows.slice(i, i + 10).map(async (row) => {
          const parsed = subscription.safeParse(row);
          if (!parsed.success) return;
          try {
            await webpush.sendNotification(parsed.data, payload, {
              vapidDetails,
              TTL: 45,
              timeout: 5000,
              urgency: "high",
            });
          } catch (e: any) {
            if ([404, 410].includes(e.statusCode))
              await q("DELETE FROM push_subscriptions WHERE endpoint=$1", [
                row.endpoint,
              ]);
            else
              console.warn(
                "Wicket notification unavailable",
                e.statusCode || "network",
              );
          }
        }),
      );
    }
  }
  return { key: vapidDetails?.publicKey || null, notify, endpoint };
}

export function recap(s: State, selection = "") {
  const bat = [...s.bat].sort((a, b) => b.runs - a.runs)[0];
  const bowl = [...s.bowl].sort(
    (a, b) => b.wickets - a.wickets || b.balls - a.balls,
  )[0];
  const result = !s.target
    ? "Australia need " + (s.runs + 1) + " to win."
    : s.runs >= s.target
      ? "Australia won by " +
        (10 - s.wickets) +
        " wicket" +
        (s.wickets === 9 ? "" : "s") +
        "."
      : s.runs === s.target - 1
        ? "Match tied."
        : "India won by " +
          (s.target - 1 - s.runs) +
          " run" +
          (s.target - 1 - s.runs === 1 ? "" : "s") +
          ".";
  const facts = [
    bat.name + " scored " + bat.runs + " off " + bat.balls + ".",
    bowl.name +
      " finished with " +
      bowl.wickets +
      "/" +
      bowl.runs +
      " in " +
      overs(bowl.balls) +
      " overs.",
    s.fours +
      " fours and " +
      s.sixes +
      " sixes brought " +
      (s.fours * 4 + s.sixes * 6) +
      " runs.",
    "The scoring rate was " + rate(s) + " per over.",
    "Extras added " + s.extras + " runs.",
  ];
  const ids = [...new Set(selection.match(/[0-4]/g) || [])];
  const chosen = ids.length === 3 && /^[0-4,\s\[\]]+$/.test(selection);
  const highlights = (chosen ? ids : ["0", "1", "2"]).map(
    (id) => facts[Number(id)],
  );
  return {
    cycle: s.cycle,
    innings: s.innings,
    summary:
      teams[s.innings - 1] +
      " finished on " +
      s.runs +
      "/" +
      s.wickets +
      " in " +
      overs(s.legalBalls) +
      " overs. " +
      result,
    highlights,
    ai: chosen,
    facts,
  };
}

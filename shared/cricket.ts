export const players = [
  [
    "A. Sharma",
    "R. Kumar",
    "V. Joshi",
    "S. Iyer",
    "K. Rao",
    "M. Patel",
    "H. Gill",
    "P. Singh",
    "A. Khan",
    "R. Das",
    "J. Shah",
  ],
  [
    "J. Wilson",
    "M. Clarke",
    "T. Marsh",
    "C. Smith",
    "A. Green",
    "D. Lewis",
    "T. White",
    "S. Abbott",
    "J. Brown",
    "R. Young",
    "M. Starc",
  ],
];
export const teams = ["IND", "AUS"];
export const buckets = ["0-5", "6-10", "11+"] as const;
export type Bucket = (typeof buckets)[number];
export type Outcome = "0" | "1" | "2" | "3" | "4" | "6" | "W" | "Wd" | "Nb";
export const outcomes: Outcome[] = [
  "0",
  "1",
  "2",
  "3",
  "4",
  "6",
  "W",
  "Wd",
  "Nb",
];
export function initial(cycle = 1, innings = 1, target = 0, seq = 0) {
  return {
    cycle,
    innings,
    target,
    seq,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overRuns: 0,
    started: false,
    striker: 0,
    partner: 1,
    bat: players[innings - 1].map((name) => ({
      name,
      runs: 0,
      balls: 0,
      out: false,
    })),
    bowl: players[2 - innings]
      .slice(6)
      .map((name) => ({ name, runs: 0, balls: 0, wickets: 0 })),
    fours: 0,
    sixes: 0,
    extras: 0,
    lastOver: null as number | null,
  };
}
export type State = ReturnType<typeof initial>;
export const over = (s: State) => Math.floor(s.legalBalls / 6) + 1;
export const overs = (n: number) => Math.floor(n / 6) + "." + (n % 6);
export const rate = (s: State) =>
  s.legalBalls ? ((s.runs * 6) / s.legalBalls).toFixed(2) : "0.00";
export function predictFor(s: State) {
  const n = over(s) + (s.started ? 1 : 0);
  return n <= 20
    ? { innings: s.innings, over: n }
    : s.innings === 1
      ? { innings: 2, over: 1 }
      : null;
}
export function points(bucket: Bucket, runs: number) {
  return [10, 3, 0][
    Math.abs(buckets.indexOf(bucket) - (runs <= 5 ? 0 : runs <= 10 ? 1 : 2))
  ];
}
export function generate(): Outcome {
  const n = Math.random();
  return n < 0.29
    ? "0"
    : n < 0.6
      ? "1"
      : n < 0.705
        ? "2"
        : n < 0.72
          ? "3"
          : n < 0.86
            ? "4"
            : n < 0.92
              ? "6"
              : n < 0.96
                ? "W"
                : n < 0.99
                  ? "Wd"
                  : "Nb";
}
export function deliver(before: State, outcome: Outcome) {
  const s = structuredClone(before),
    n = over(s),
    batter = s.bat[s.striker],
    bowler = s.bowl[(n - 1) % 5];
  const isLegal = outcome !== "Wd" && outcome !== "Nb",
    isWicket = outcome === "W",
    runs = isLegal ? Number(outcome) || 0 : 1;
  const ball = (s.legalBalls % 6) + 1;
  s.seq++;
  s.runs += runs;
  s.overRuns += runs;
  bowler.runs += runs;
  s.started = true;
  if (isLegal) {
    s.legalBalls++;
    batter.balls++;
    bowler.balls++;
    batter.runs += runs;
    if (runs === 4) s.fours++;
    if (runs === 6) s.sixes++;
    if (isWicket) {
      s.wickets++;
      bowler.wickets++;
      batter.out = true;
      if (s.wickets < 10) s.striker = s.wickets + 1;
    }
    if (runs % 2) [s.striker, s.partner] = [s.partner, s.striker];
  } else s.extras++;
  const completed = isLegal && ball === 6;
  if (completed) {
    s.lastOver = s.overRuns;
    s.overRuns = 0;
    s.started = false;
    [s.striker, s.partner] = [s.partner, s.striker];
  }
  const ended =
    s.wickets === 10 ||
    s.legalBalls === 120 ||
    (s.target > 0 && s.runs >= s.target);
  const next = !ended
    ? s
    : s.innings === 1
      ? initial(s.cycle, 2, s.runs + 1, s.seq)
      : initial(s.cycle + 1, 1, 0, s.seq);
  return {
    next,
    final: s,
    completed,
    ended,
    event: {
      type: "ball" as const,
      matchId: "demo",
      seq: s.seq,
      cycle: s.cycle,
      innings: s.innings,
      over: n,
      ball,
      batter: batter.name,
      bowler: bowler.name,
      runs,
      outcome,
      isLegal,
      isWicket,
      ended,
      score: {
        runs: s.runs,
        wickets: s.wickets,
        overs: overs(s.legalBalls),
        runRate: Number(rate(s)),
      },
      createdAt: Date.now(),
      commentary: "",
    },
  };
}
export type Ball = ReturnType<typeof deliver>["event"];
export type Chat = { id: number; name: string; text: string };
export type Rank = { name: string; points: number; correct: number };

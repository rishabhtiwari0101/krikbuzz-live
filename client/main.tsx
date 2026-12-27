import { Account, forget, useAccount } from "./account";
import {
  Alerts,
  Voice,
  Share,
  Scorecard,
  Recap,
  FormChart,
  useInnings,
} from "./features";
import {
  TableProperties,
  Sun,
  Moon,
  MessageCircleQuestion,
} from "lucide-react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowRight,
  Check,
  ChevronDown,
  LogIn,
  MessagesSquare,
  Radio,
  Send,
  Target,
  Trophy,
  X,
} from "lucide-react";
import { api, base, useMatch } from "./live";
import {
  buckets,
  overs,
  over,
  predictFor,
  rate,
  teams,
  type Ball,
  type Rank,
  type State,
} from "../shared/cricket";
import "./style.css";
import "./match.css";
function Stadium() {
  return (
    <svg
      className="stadium"
      viewBox="0 0 720 260"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id="sky" x2="0" y2="1">
          <stop stopColor="#142c51" />
          <stop offset=".31" stopColor="#9d5d78" />
          <stop offset=".57" stopColor="#ffa267" />
          <stop offset="1" stopColor="#ffe0a0" />
        </linearGradient>
        <linearGradient id="field" x2="0" y2="1">
          <stop stopColor="#3eae88" />
          <stop offset="1" stopColor="#15516b" />
        </linearGradient>
        <linearGradient id="beam" x2="0" y2="1">
          <stop stopColor="#e3faff" stopOpacity=".57" />
          <stop offset="1" stopColor="#baf9ff" stopOpacity="0" />
        </linearGradient>
        <pattern id="fans" width="37" height="14" patternUnits="userSpaceOnUse">
          <path
            stroke="#7ba5bb"
            strokeWidth="2"
            strokeDasharray="2 3 1 6 2 8 2 4"
            d="M0 4h37M-7 10h44"
          />
          <path
            stroke="#ffcf91"
            strokeWidth="2"
            strokeDasharray="2 12 1 9"
            d="M3 7h34"
          />
        </pattern>
        <pattern id="lamp" width="6" height="6" patternUnits="userSpaceOnUse">
          <circle cx="3" cy="3" r="2.5" fill="white" />
        </pattern>
      </defs>
      <rect width="720" height="260" fill="url(#sky)" />
      <circle cx="440" cy="126" r="35" fill="#ffe7a6" />
      <path
        d="M0 110L130 135L250 113L285 126L310 107L350 122L380 115L433 136L476 112L497 118L550 80L565 98L640 55L720 110V250H0Z"
        fill="#704862"
      />
      <path
        d="M0 130L250 150L320 130L380 148L463 120L500 129L610 90L660 110L720 75V260H0Z"
        fill="#352e4a"
      />
      <path
        d="M370 75q5 -4 10 1q5 -6 11 -4M395 61q4 -2 7 1q3 -4 7 -2M340 85q4 -4 8 1q4 -4 8 -2"
        fill="none"
        stroke="#412f46"
        strokeWidth="2"
      />
      {[80, 270, 540, 715].map((x, i) => (
        <g
          key={x}
          transform={"translate(" + x + " " + [27, 75, 44, 0][i] + ")"}
        >
          <path stroke="#446683" strokeWidth="6" d="M0 20V195" />
          <g transform={"rotate(" + (i > 1 ? 14 : -14) + ")"}>
            <path fill="url(#beam)" d="M-33 20L-140 230H140L33 20Z" />
            <rect
              width="66"
              height="24"
              x="-33"
              fill="url(#lamp)"
              style={{ filter: "drop-shadow(0 0 9px #aaf4ff)" }}
            />
          </g>
        </g>
      ))}
      <path
        fill="#132d45"
        stroke="#5590ae"
        strokeWidth="4"
        d="M0 108Q360 194 720 86V260H0Z"
      />
      <path fill="url(#fans)" d="M0 112Q360 198 720 90V260H0Z" />
      {[140, 170, 200].map((y) => (
        <path
          key={y}
          stroke={y === 170 ? "#61dbcd" : "#365d79"}
          strokeWidth="4"
          fill="none"
          d={"M0 " + y + "q360 90 720 -24"}
        />
      ))}
      <ellipse
        cx="365"
        cy="280"
        rx="420"
        ry="68"
        fill="url(#field)"
        stroke="#9adfcb"
        strokeWidth="3"
      />
      <ellipse
        cx="365"
        cy="280"
        rx="310"
        ry="57"
        fill="none"
        stroke="#85e1c3"
        strokeWidth="2"
      />
      <path d="M336 242h65l20 32h-104Z" fill="#a7ab83" />
    </svg>
  );
}
function Dot({ b }: { b: Ball }) {
  return (
    <span className={"dot d" + b.outcome}>
      {b.outcome === "0" ? "•" : b.outcome}
    </span>
  );
}
function Score({ s, balls }: { s: State; balls: Ball[] }) {
  const bowler = s.bowl[(over(s) - 1) % 5];
  const recent = balls
    .filter((b) => b.cycle === s.cycle && b.innings === s.innings)
    .slice(-6);
  return (
    <section className="score">
      <div className="hero">
        <Stadium />
        <div className="relative">
          <div className="eyebrow">
            {s.innings === 1 ? "1st" : "2nd"} innings <span> / </span>{" "}
            {s.target ? "Australia chasing " + s.target : "India batting"}
          </div>
          <div className="team" aria-live="polite" aria-atomic="true">
            <span className={"flag f" + s.innings} /> {teams[s.innings - 1]}{" "}
            <strong>
              {s.runs}/{s.wickets}
            </strong>
            <span className="over">
              {overs(s.legalBalls)} <small>OV</small>
            </span>
          </div>
          <div className="flex items-center gap-4">
            <span>
              CRR <b>{rate(s)}</b>
            </span>
            {s.target > 0 && (
              <span>
                RRR{" "}
                <b>
                  {(((s.target - s.runs) * 6) / (120 - s.legalBalls)).toFixed(
                    2,
                  )}
                </b>
              </span>
            )}
            {s.target > 0 && (
              <span>
                Need <b>{s.target - s.runs}</b> off <b>{120 - s.legalBalls}</b>
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="stats">
        <div>
          <div className="eyebrow">Batting</div>
          {[s.striker, s.partner].map((i) => (
            <div className="player" key={i}>
              <span>
                {s.bat[i].name}
                {i === s.striker && <em> *</em>}
              </span>
              <span>
                {s.bat[i].runs} <small>({s.bat[i].balls})</small>
              </span>
            </div>
          ))}
        </div>
        <div>
          <div className="eyebrow">Bowling</div>
          <div className="player">
            <span>{bowler.name}</span>
            <span>
              {bowler.wickets}/{bowler.runs}
            </span>
          </div>
          <small>{overs(bowler.balls)} overs</small>
        </div>
        <div>
          <div className="eyebrow">Last 6 balls</div>
          <div className="flex gap-2">
            {recent.map((b) => (
              <Dot key={b.seq} b={b} />
            ))}
            {!recent.length && <small>Awaiting delivery</small>}
          </div>
        </div>
      </div>
    </section>
  );
}
const tabs = [
  "Live feed",
  "Fan chat",
  "Rankings",
  "Ask the match",
  "Scorecard",
];
const icons = [
  Radio,
  MessagesSquare,
  Trophy,
  MessageCircleQuestion,
  TableProperties,
];
function Standings({ cycle, leaders }: { cycle: number; leaders: Rank[] }) {
  const [selected, select] = useState(0);
  const [saved, set] = useState<Rank[] | null>(null);
  const [error, warn] = useState(false);
  const [retry, refresh] = useState(0);
  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    warn(false);
    api(base + "/leaderboard?cycle=" + selected)
      .then((r) => {
        if (!cancelled) set(r.leaderboard);
      })
      .catch(() => {
        if (!cancelled) warn(true);
      });
    return () => {
      cancelled = true;
    };
  }, [selected, retry]);
  const rows = selected ? saved : leaders;
  return (
    <div className="inner">
      <h2>
        <Trophy /> Leaderboard
      </h2>
      <div className="archiveNav">
        <button
          disabled={(selected || cycle) <= 1}
          onClick={() => {
            set(null);
            select((selected || cycle) - 1);
          }}
        >
          Previous match
        </button>
        <strong aria-live="polite">
          {selected ? "Final" : "Live"} #{selected || cycle}
        </strong>
        {selected > 0 && (
          <button
            onClick={() => {
              set(null);
              select(selected + 1 === cycle ? 0 : selected + 1);
            }}
          >
            Newer
          </button>
        )}
        {selected > 0 && <button onClick={() => select(0)}>Live</button>}
      </div>
      {selected > 0 && error ? (
        <p role="alert">
          Could not load standings.{" "}
          <button onClick={() => refresh((n) => n + 1)}>Retry</button>
        </p>
      ) : !rows ? (
        <p role="status">Loading standings...</p>
      ) : rows.length === 0 ? (
        <p>
          {selected
            ? "No scored predictions for this match."
            : "Rankings appear after predictions are scored."}
        </p>
      ) : (
        rows.map((r, i) => (
          <article key={i}>
            #{i + 1} <b>{r.name}</b>
            <small>{r.correct} exact</small>
            <em className="ml-auto">{r.points} pts</em>
          </article>
        ))
      )}
    </div>
  );
}
function App() {
  const { data, status, messages, leaders } = useMatch();
  const history = useInnings(data?.state);
  const [filter, setFilter] = useState("All");
  const [dark, theme] = useState(localStorage.getItem("theme") === "night");
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "night" : "day";
    localStorage.setItem("theme", dark ? "night" : "day");
  }, [dark]);
  const { name, user, open: login, show } = useAccount();
  const [tab, select] = useState(0);
  useEffect(() => {
    function scroll() {
      document.body.classList.toggle("scrolled", window.scrollY > 250);
    }
    window.addEventListener("scroll", scroll, { passive: true });
    scroll();
    return () => window.removeEventListener("scroll", scroll);
  }, []);
  const [pick, save] = useState(""),
    [error, alert] = useState(""),
    [busy, wait] = useState(false),
    [text, write] = useState(""),
    [answer, reply] = useState(""),
    [archive, setArchive] = useState<Ball[] | null>(null),
    [loadingPage, setLoadingPage] = useState(false);
  const feed = archive ?? data?.balls.slice(-12) ?? [];
  async function loadPage(before: number) {
    setLoadingPage(true);
    try {
      const page = await api(base + "/history?before=" + before);
      if (page.balls.length) setArchive(page.balls);
      else alert("No earlier deliveries found.");
    } catch {
      alert("Could not load deliveries. Check your connection and retry.");
    } finally {
      setLoadingPage(false);
    }
  }
  const [asked, remember] = useState("");
  const s = data?.state,
    t = s && predictFor(s),
    windowId = [s?.cycle, t?.innings, t?.over].join("-");
  useEffect(() => {
    save("");
    if (!name || !t) return;
    let ignore = false;
    api(base + "/predictions/me")
      .then((r) => {
        if (!ignore)
          save(
            r.predictions.find(
              (p: any) => p.innings === t.innings && p.over === t.over,
            )?.bucket || "",
          );
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [windowId, name, status]);
  useEffect(() => {
    if (error) {
      const id = setTimeout(() => alert(""), 5500);
      return () => clearTimeout(id);
    }
  }, [error]);
  function logout() {
    forget();
    save("");
    write("");
    user(null);
  }
  async function action(kind: string, value: string) {
    if (!name && kind !== "ask") return show(true);
    if (busy) return;
    if (kind === "ask") {
      remember(value);
      reply("");
    }
    wait(true);
    alert("");
    try {
      const r = await api(
        base + "/" + kind,
        kind === "ask"
          ? { question: value }
          : kind === "chat"
            ? { text: value }
            : { ...t, bucket: value },
      );
      if (kind === "predictions") save(value);
      else {
        if (kind === "ask") reply(r.answer);
        write("");
      }
    } catch (e) {
      alert(String(e).replace("Error: ", ""));
      if (String(e).includes("Sign in first")) {
        logout();
        show(true);
      }
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <div className="logo">
            <img src="/mark.svg" width="33" alt="" />
            krikbuzz <em>live</em>
          </div>
          <div className="tools">
            <Alerts notify={alert} />
            <button
              aria-label={dark ? "Day mode" : "Night mode"}
              title={dark ? "Day mode" : "Night mode"}
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun size={19} /> : <Moon size={18} />}
            </button>
            <button
              className="signin"
              aria-label={name ? "My account" : "Sign in"}
              onClick={() => show(true)}
            >
              {name ? (
                <>
                  {name.slice(0, 16)} <ChevronDown size={16} />
                </>
              ) : (
                <>
                  <LogIn size={16} /> Sign in
                </>
              )}
            </button>
          </div>
        </div>
      </header>
      {data && (
        <div className="mini">
          <span>
            {teams[data.state.innings - 1]} {data.state.runs}/
            {data.state.wickets} {"\u00b7"} {overs(data.state.legalBalls)} ov
          </span>
          <em>{status}</em>
        </div>
      )}
      <main className="wrap">
        <div className="heading">
          <div>
            <div className="eyebrow">T20 &middot; Demo match {s?.cycle}</div>
            <h1>
              India <span>vs</span> Australia
            </h1>
          </div>
          <div className="flex items-center gap-4">
            {s && <Share s={s} notify={alert} />}
            <span
              role="status"
              className={"badge " + (status === "Live" ? "on" : "")}
            >
              <i />
              {status}
            </span>
          </div>
        </div>
        {status !== "Live" && data && (
          <p>
            Saved score · {new Date(data.updatedAt).toLocaleString()} ·
            Retrying…
          </p>
        )}
        {!s || !data ? (
          <div className="panel">
            Loading match…{" "}
            <button onClick={() => location.reload()}>Retry</button>
          </div>
        ) : (
          <>
            <Score s={s} balls={data.balls} />
            <div className="layout">
              <aside>
                <section className="panel predict">
                  <h2>
                    <Target /> Predict the over
                  </h2>
                  {t ? (
                    <>
                      <p>
                        How many runs in{" "}
                        {t.innings !== s.innings ? "the next innings, " : ""}
                        <b>over {t.over}</b>?
                      </p>
                      <div className="flex gap-2">
                        {buckets.map((b) => (
                          <button
                            key={b}
                            className={pick === b ? "chosen" : ""}
                            onClick={() => action("predictions", b)}
                            disabled={!!pick || busy || status !== "Live"}
                          >
                            {pick === b && <Check size={15} />}
                            {b}
                          </button>
                        ))}
                      </div>
                      <small>
                        {pick
                          ? "Prediction locked · " + pick + " runs"
                          : "Exact +10 pts  ·  Adjacent +3 pts"}
                      </small>
                    </>
                  ) : (
                    <p>Predictions reopen next match.</p>
                  )}
                </section>
                <FormChart balls={data.balls} s={s} open={() => select(4)} />
                {history[0] && (
                  <section className="panel desktop">
                    <Recap entry={history[0]} />
                  </section>
                )}
                <section className="panel desktop">
                  <h2>
                    <MessageCircleQuestion /> Ask the match
                  </h2>
                  {[
                    "Who is the top scorer in the match?",
                    "How many sixes?",
                    "What is the run rate?",
                  ].map((q) => (
                    <button
                      key={q}
                      className="question"
                      onClick={() => {
                        select(3);
                        action("ask", q);
                      }}
                    >
                      {q}
                      <ArrowRight size={15} />
                    </button>
                  ))}
                </section>
              </aside>
              <section className="panel feed">
                <nav aria-label="Match sections">
                  {[0, 4, 1, 2, 3].map((i) => {
                    const label = tabs[i];
                    const Icon = icons[i];
                    return (
                      <button
                        key={label}
                        aria-label={label}
                        aria-pressed={tab === i}
                        onClick={() => {
                          select(i);
                          alert("");
                          write("");
                        }}
                      >
                        <Icon size={17} />
                        <span className="wideLabel">{label}</span>
                        <span className="shortLabel">
                          {["Feed", "Chat", "Ranks", "Ask", "Scorecard"][i]}
                        </span>
                      </button>
                    );
                  })}
                </nav>
                {tab === 4 ? (
                  <Scorecard s={s} history={history} />
                ) : tab === 0 ? (
                  <div>
                    <div className="feedtitle">
                      <h2>
                        <Activity /> Ball by ball
                      </h2>
                      <div className="filters">
                        {["All", "4s & 6s", "Wickets"].map((f) => (
                          <button
                            key={f}
                            aria-pressed={filter === f}
                            onClick={() => setFilter(f)}
                          >
                            {f}
                          </button>
                        ))}
                      </div>
                    </div>
                    {archive && (
                      <div className="archiveNav">
                        <span aria-live="polite">
                          Balls #{feed[0].seq} to #{feed.at(-1)!.seq}
                        </span>
                        <button
                          disabled={loadingPage}
                          onClick={() => setArchive(null)}
                        >
                          Back to live
                        </button>
                        {feed.at(-1)!.seq < s.seq - 12 && (
                          <button
                            disabled={loadingPage}
                            onClick={() =>
                              loadPage(
                                Math.min(feed.at(-1)!.seq + 31, s.seq - 11),
                              )
                            }
                          >
                            Newer balls
                          </button>
                        )}
                      </div>
                    )}
                    {!feed.length && <p>Waiting for the first ball...</p>}
                    {filter !== "All" &&
                      !feed.some((b) =>
                        filter === "Wickets" ? b.isWicket : b.runs >= 4,
                      ) && (
                        <p className="inner">
                          No {filter === "Wickets" ? "wickets" : "boundaries"}{" "}
                          on this page.
                        </p>
                      )}
                    {feed
                      .filter(
                        (b) =>
                          filter === "All" ||
                          (filter === "Wickets" ? b.isWicket : b.runs >= 4),
                      )
                      .reverse()
                      .map((b) => (
                        <article
                          key={b.seq}
                          className={
                            b.isWicket
                              ? "wicket"
                              : b.runs >= 4
                                ? "boundary"
                                : ""
                          }
                        >
                          <small>
                            {b.over - 1}.{b.ball}
                          </small>
                          <Dot b={b} />
                          <div>
                            <b>
                              {archive && (
                                <small>
                                  Match {b.cycle} / Innings {b.innings} /{" "}
                                </small>
                              )}
                              {b.bowler} to {b.batter}
                            </b>
                            <p>{b.commentary}</p>
                          </div>
                          <small className="ml-auto">
                            <span className="teamLabel">
                              {teams[b.innings - 1]}{" "}
                            </span>
                            {b.score.runs}/{b.score.wickets}
                          </small>
                        </article>
                      ))}
                    {feed[0]?.seq > 1 && (
                      <button
                        className="more"
                        disabled={loadingPage}
                        onClick={() => loadPage(feed[0].seq)}
                      >
                        {loadingPage ? "Loading..." : "Earlier balls"}{" "}
                        <ChevronDown size={16} />
                      </button>
                    )}
                  </div>
                ) : tab === 2 ? (
                  <Standings cycle={s.cycle} leaders={leaders} />
                ) : (
                  <div className="inner">
                    <h2>{tab === 1 ? "Fan chat" : "Ask the match"}</h2>
                    {tab === 3 && (
                      <>
                        <p>
                          Ask about the whole match, either innings, a batter,
                          or the chase.
                        </p>
                        <button
                          className="question"
                          onClick={() =>
                            action("ask", "Who is the top scorer in the match?")
                          }
                        >
                          Who is the top scorer in the match?{" "}
                          <ArrowRight size={15} />
                        </button>
                        <Voice
                          ask={(v) => action("ask", v)}
                          disabled={busy || status !== "Live"}
                          answer={answer}
                          notify={alert}
                        />
                        {asked && <b>{asked}</b>}
                        {busy && <p role="status">Checking the scorecard...</p>}
                        {answer && (
                          <p role="status" className="answer">
                            {answer}
                          </p>
                        )}
                      </>
                    )}
                    <form
                      className="flex gap-2 my-4"
                      onSubmit={(e) => {
                        e.preventDefault();
                        action(tab === 1 ? "chat" : "ask", text);
                      }}
                    >
                      <input
                        aria-label={tab === 1 ? "Message" : "Question"}
                        placeholder={
                          tab === 1
                            ? "Join the conversation…"
                            : "Ask a question…"
                        }
                        value={text}
                        onChange={(e) => write(e.target.value)}
                        maxLength={tab === 1 ? 300 : 250}
                        required
                      />
                      <button
                        aria-label="Send"
                        className="primary"
                        disabled={busy || status !== "Live"}
                      >
                        <Send size={18} />
                      </button>
                    </form>
                    {tab === 1 && (
                      <div aria-live="polite">
                        {messages.length === 0 && (
                          <p>Start the conversation.</p>
                        )}
                        {messages
                          .slice()
                          .reverse()
                          .map((m) => (
                            <article key={m.id}>
                              <em>{m.name}</em> {m.text}
                            </article>
                          ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          </>
        )}
        {error && (
          <button className="toast" role="alert" onClick={() => alert("")}>
            {error} <X size={15} />
          </button>
        )}
      </main>
      {login && (
        <Account
          name={name}
          logout={logout}
          close={() => show(false)}
          success={(n) => {
            user(n);
            show(false);
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  void navigator.serviceWorker.register("/sw.js");

import { useEffect, useState, useRef } from "react";
import {
  Bell,
  BellRing,
  Mic,
  Square,
  Volume2,
  VolumeX,
  ChevronRight,
  ClipboardCheck,
  Share2,
} from "lucide-react";
import { base, api } from "./live";
import { teams, overs, type Ball, type State } from "../shared/cricket";
export function Alerts({ notify }: { notify: (text: string) => void }) {
  const [on, toggle] = useState(false),
    [busy, wait] = useState(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator && "PushManager" in window)) return;
    navigator.serviceWorker.ready
      .then(async (reg) => {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          toggle(true);
          await api(base + "/push", sub.toJSON());
        }
      })
      .catch(() => {});
  }, []);
  async function change() {
    if (!(
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      "Notification" in window
    ))
      return notify(
        "Wicket alerts need a browser with Web Push. On iPhone, install the app first.",
      );
    wait(true);
    try {
      if (!on && (await Notification.requestPermission()) !== "granted")
        throw Error("Allow notifications for this site in browser settings.");
      const reg = await navigator.serviceWorker.getRegistration();
      if (!reg?.active)
        throw Error("Open the installed or production version to get alerts.");
      const existing = await reg.pushManager.getSubscription();
      if (on && existing) {
        await existing.unsubscribe();
        toggle(false);
        await fetch("/api" + base + "/push", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: existing.endpoint }),
        });
        notify("Wicket alerts off");
      } else {
        const { publicKey } = await api(base + "/push/key");
        if (!publicKey)
          throw Error("Wicket alerts are not configured on this server.");
        const sub =
          existing ||
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: publicKey,
          }));
        try {
          await api(base + "/push", sub.toJSON());
        } catch (e) {
          await sub.unsubscribe();
          throw e;
        }
        toggle(true);
        notify("You'll get a notification when a wicket falls.");
      }
    } catch (e) {
      notify(
        e instanceof Error ? e.message : "Unable to change wicket alerts.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <button
      className="alertButton"
      disabled={busy}
      aria-pressed={on}
      title={on ? "Turn off wicket alerts" : "Turn on wicket alerts"}
      aria-label="Wicket alerts"
      onClick={change}
    >
      {on ? <BellRing size={18} /> : <Bell size={18} />}
      <span>{busy ? "Updating…" : on ? "Alerts on" : "Wicket alerts"}</span>
    </button>
  );
}
type Recognition = {
  lang: string;
  start: () => void;
  abort: () => void;
  onresult: (e: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
};
type VoiceWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
export function Voice({
  ask,
  disabled,
  answer,
  notify,
}: {
  ask: (value: string) => void;
  disabled: boolean;
  answer: string;
  notify: (v: string) => void;
}) {
  const recognition = useRef<Recognition | null>(null);
  const [listening, listen] = useState(false),
    [speaking, speak] = useState(false),
    [heard, transcript] = useState("");
  const w = window as VoiceWindow;
  const Speech = w.SpeechRecognition || w.webkitSpeechRecognition;
  useEffect(
    () => () => {
      recognition.current?.abort();
      window.speechSynthesis?.cancel();
    },
    [],
  );
  function record() {
    if (!Speech) return;
    if (listening) {
      recognition.current?.abort();
      return;
    }
    window.speechSynthesis?.cancel();
    const r = (recognition.current = new Speech());
    r.lang = "en-IN";
    r.onend = () => listen(false);
    r.onerror = (e) => {
      if (e.error !== "aborted")
        notify(
          e.error === "not-allowed"
            ? "Microphone permission denied. Type your question instead."
            : "Could not hear that. Try again or type your question.",
        );
    };
    r.onresult = (e) => {
      const question = e.results[0][0].transcript.trim();
      transcript(question);
      if (question) ask(question);
    };
    try {
      r.start();
      listen(true);
    } catch {
      notify("Voice input unavailable. Type your question instead.");
    }
  }
  function read() {
    window.speechSynthesis.cancel();
    if (speaking) {
      speak(false);
      return;
    }
    const u = new SpeechSynthesisUtterance(answer);
    u.lang = "en-IN";
    u.onend = u.onerror = () => speak(false);
    speak(true);
    window.speechSynthesis.speak(u);
  }
  return (
    <div className="voice">
      {Speech ? (
        <button
          type="button"
          onClick={record}
          disabled={disabled}
          aria-pressed={listening}
        >
          {listening ? <Square size={15} /> : <Mic size={16} />}
          {listening ? "Listening…" : "Ask by voice"}
        </button>
      ) : (
        <small>
          Voice input is unavailable in this browser. You can type below.
        </small>
      )}
      {answer && "speechSynthesis" in window && (
        <button type="button" onClick={read}>
          {speaking ? <VolumeX size={15} /> : <Volume2 size={15} />}
          {speaking ? "Stop" : "Read aloud"}
        </button>
      )}
      {heard && <small className="w-full">You asked “{heard}”</small>}
    </div>
  );
}
export function Share({
  s,
  notify,
}: {
  s: State;
  notify: (message: string) => void;
}) {
  const [copied, copy] = useState(false);
  async function share() {
    const text =
      teams[s.innings - 1] +
      " " +
      s.runs +
      "/" +
      s.wickets +
      " (" +
      overs(s.legalBalls) +
      " overs) · Krikbuzz Live T20 demo";
    try {
      if (navigator.share)
        await navigator.share({ text, url: location.origin });
      else {
        await navigator.clipboard.writeText(text + " " + location.origin);
        copy(true);
        setTimeout(() => copy(false), 3000);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError")
        notify("Sharing unavailable. Copy the page link from your browser.");
    }
  }
  return (
    <button aria-label="Share score" title="Share score" onClick={share}>
      {copied ? <ClipboardCheck size={18} /> : <Share2 size={18} />}
    </button>
  );
}
export type Archived = {
  state: State;
  summary: {
    summary: string;
    highlights: string[];
    ai: boolean;
    cycle: number;
    innings: number;
  };
};
export function useInnings(s?: State) {
  const [history, update] = useState<Archived[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("innings") || "[]");
    } catch {
      return [];
    }
  });
  useEffect(() => {
    let active = true;
    function load() {
      api(base + "/innings")
        .then(({ innings }) => {
          if (active) {
            update(innings);
            localStorage.setItem("innings", JSON.stringify(innings));
          }
        })
        .catch(() => {});
    }
    load();
    window.addEventListener("summary", load);
    window.addEventListener("online", load);
    return () => {
      active = false;
      window.removeEventListener("summary", load);
      window.removeEventListener("online", load);
    };
  }, [s?.cycle, s?.innings]);
  return history;
}
export function Scorecard({ s, history }: { s: State; history: Archived[] }) {
  const [selected, choose] = useState("");
  const entry = history.find((h) => selected === String(h.state.seq));
  const a = entry?.state || s;
  return (
    <div className="inner scorecard">
      <select
        aria-label="Choose innings"
        value={entry ? selected : ""}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">Live · {teams[s.innings - 1]} batting</option>
        {history.map(({ state: t }) => (
          <option key={t.seq} value={t.seq}>
            Match {t.cycle} · {teams[t.innings - 1]} {t.runs}/{t.wickets} (
            {overs(t.legalBalls)})
          </option>
        ))}
      </select>
      {entry && <Recap entry={entry} />}
      <table>
        <caption>Batting</caption>
        <thead>
          <tr>
            <th>Batter</th>
            <th>R</th>
            <th>B</th>
            <th>SR</th>
          </tr>
        </thead>
        <tbody>
          {a.bat.map((b, i) => (
            <tr key={b.name}>
              <td>
                {b.name}{" "}
                <small>
                  {b.out
                    ? "out"
                    : !entry && i === a.striker
                      ? "*"
                      : b.balls || i === a.partner || i === a.striker
                        ? "not out"
                        : "—"}
                </small>
              </td>
              <td>{b.runs}</td>
              <td>{b.balls}</td>
              <td>{b.balls ? ((100 * b.runs) / b.balls).toFixed(1) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Extras {a.extras} · Fours {a.fours} · Sixes {a.sixes}
      </p>
      <table>
        <caption>Bowling</caption>
        <thead>
          <tr>
            <th>Bowler</th>
            <th>O</th>
            <th>R</th>
            <th>W</th>
            <th>Econ</th>
          </tr>
        </thead>
        <tbody>
          {a.bowl.map((b) => (
            <tr key={b.name}>
              <td>{b.name}</td>
              <td>{overs(b.balls)}</td>
              <td>{b.runs}</td>
              <td>{b.wickets}</td>
              <td>{b.balls ? ((6 * b.runs) / b.balls).toFixed(2) : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Recap({ entry }: { entry: Archived }) {
  const r = entry.summary;
  return (
    <div className="recap">
      <div className="eyebrow">
        Match {r.cycle} · {r.ai ? "AI highlights" : "Innings highlights"}
      </div>
      <h2>{r.summary}</h2>
      <ul>
        {r.highlights.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
    </div>
  );
}
export function FormChart({
  balls,
  s,
  open,
}: {
  balls: Ball[];
  s: State;
  open: () => void;
}) {
  const list = balls.filter(
    (b) => b.cycle === s.cycle && b.innings === s.innings,
  );
  const counts = Array.from(new Set(list.map((b) => b.over)))
    .slice(-6)
    .map((n) => {
      const a = list.filter((b) => b.over === n);
      return {
        n,
        r: a.reduce((v, b) => v + b.runs, 0),
        w: a.some((b) => b.isWicket),
        complete: a.filter((b) => b.isLegal).length === 6,
      };
    })
    .filter((x, i, all) => i > 0 || x.complete || all.length === 1);
  const max = Math.max(10, ...counts.map((c) => c.r));
  return (
    <section className="panel momentum">
      <button onClick={open}>
        Runs per over <ChevronRight size={16} />
      </button>
      <div className="bars">
        {counts.map(({ n, r, w, complete }) => (
          <div
            key={n}
            title={"Over " + n + ", " + r + " runs" + (w ? ", wicket" : "")}
          >
            <b>
              {r}
              {w && <i />}
            </b>
            <span
              className={complete ? "" : "active"}
              style={{ height: Math.max(3, (56 * r) / max) }}
            />
            <small>{n}</small>
          </div>
        ))}
      </div>
      <small>
        <i /> Wicket <span className="float-right">Latest six overs</span>
      </small>
    </section>
  );
}

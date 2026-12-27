import { useEffect, useState } from "react";
import type { State, Ball, Chat, Rank } from "../shared/cricket";
export const base = "/matches/demo";
export async function api(path: string, data?: unknown) {
  const token = sessionStorage.getItem("token");
  const res = await fetch("/api" + path, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const json = await res.json();
  if (
    res.status === 401 &&
    token &&
    token === sessionStorage.getItem("token") &&
    json.error === "Sign in first"
  )
    window.dispatchEvent(new Event("expired"));
  if (!res.ok) throw Error(json.error || "Request failed");
  return json;
}
type Snapshot = { state: State; balls: Ball[]; updatedAt: number; ai: boolean };
function read(): Snapshot | null {
  try {
    return JSON.parse(localStorage.getItem("score") || "null");
  } catch {
    return null;
  }
}
export function useMatch() {
  const [data, set] = useState(read),
    [status, setStatus] = useState("Connecting"),
    [messages, chat] = useState<Chat[]>([]),
    [leaders, rank] = useState<Rank[]>([]);
  useEffect(() => {
    let current = read(),
      done = false,
      ws: WebSocket | undefined,
      timer: number,
      backoff = 500;
    function update(change: Partial<Snapshot>) {
      if (!current || done) return;
      current = { ...current, ...change };
      set(current);
      try {
        localStorage.setItem("score", JSON.stringify(current));
      } catch {}
    }
    function retry() {
      if (done) return;
      setStatus(navigator.onLine ? "Reconnecting" : "Offline");
      clearTimeout(timer);
      timer = window.setTimeout(connect, backoff);
      backoff = Math.min(backoff * 2, 8000);
    }
    async function connect() {
      try {
        if (!current) {
          const snapshot = await api(base);
          current = snapshot;
          update(snapshot);
        }
        if (done || !current) return;
        const socket = (ws = new WebSocket(
          (location.protocol === "https:" ? "wss://" : "ws://") +
            location.host +
            "/ws?matchId=demo&since=" +
            current.state.seq +
            (document.hidden ? "&hidden=1" : ""),
        ));
        let last = current.state.seq;
        socket.onopen = async () => {
          visibility();
          backoff = 500;
          try {
            const snapshot = await api(base);
            if (socket !== ws || done || socket.readyState !== WebSocket.OPEN)
              return;
            if (snapshot.state.seq >= current!.state.seq) update(snapshot);
            setStatus("Live");
            void api(base + "/chat")
              .then(({ messages }) => {
                if (socket === ws && !done)
                  chat((prev) =>
                    [
                      ...new Map(
                        [...messages, ...prev].map((m) => [m.id, m]),
                      ).values(),
                    ]
                      .sort((a, b) => a.id - b.id)
                      .slice(-50),
                  );
              })
              .catch(() => {});
            void api(base + "/leaderboard")
              .then(({ leaderboard }) => {
                if (socket === ws && !done) rank(leaderboard);
              })
              .catch(() => {});
          } catch {
            socket.close();
          }
        };
        socket.onmessage = (e) => {
          if (done || !current || socket !== ws) return;
          const m = JSON.parse(e.data);
          if (m.type === "ball") {
            if (m.seq <= last) return;
            if (m.seq !== last + 1) return socket.close();
            last = m.seq;
            if (m.seq > current.state.seq)
              update({
                balls: [
                  ...current.balls.filter((b) => b.seq < m.seq).slice(-59),
                  m,
                ],
              });
          }
          if (m.type === "state" && m.state.seq >= current.state.seq)
            update({ state: m.state, updatedAt: Date.now() });
          if (m.type === "commentary")
            update({
              balls: current.balls.map((b) =>
                b.seq === m.seq ? { ...b, commentary: m.text } : b,
              ),
            });
          if (m.type === "summary") window.dispatchEvent(new Event("summary"));
          if (m.type === "chat")
            chat((prev) => [
              ...prev.filter((c) => c.id !== m.message.id).slice(-49),
              m.message,
            ]);
          if (m.type === "leaderboard") rank(m.leaderboard);
        };
        socket.onclose = (e) => {
          if (e.code === 1008) current = null;
          retry();
        };
      } catch {
        retry();
      }
    }
    function visibility() {
      if (ws?.readyState === WebSocket.OPEN)
        ws.send(document.hidden ? "hidden" : "visible");
    }
    document.addEventListener("visibilitychange", visibility);
    function wake() {
      clearTimeout(timer);
      if (!ws || ws.readyState === WebSocket.CLOSED) void connect();
    }
    function offline() {
      setStatus("Offline");
      ws?.close();
    }
    window.addEventListener("online", wake);
    window.addEventListener("offline", offline);
    void connect();
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      done = true;
      clearTimeout(timer);
      ws?.close();
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", offline);
    };
  }, []);
  return { data, status, messages, leaders };
}

import { WebSocket } from "ws";
import type { Ball } from "../shared/cricket";
import { describe } from "./ai";

// A hidden tab keeps its replay cursor and score up to date without spending AI quota.
export function audience(changed: (active: boolean) => void) {
  const visible = new Set<WebSocket>();
  function track(ws: WebSocket, hidden: boolean) {
    function show(value: boolean) {
      const was = visible.size > 0;
      if (value) visible.add(ws);
      else visible.delete(ws);
      const active = visible.size > 0;
      if (was !== active) changed(active);
    }
    show(!hidden);
    ws.on("message", (data) => {
      const signal = data.toString();
      if (signal === "visible" || signal === "hidden")
        show(signal === "visible");
    });
    ws.once("close", () => show(false));
  }
  function prune() {
    // The close handshake can precede the server's close event.
    if (!visible.size) return;
    for (const ws of visible) {
      if (ws.readyState === WebSocket.OPEN) return;
      visible.delete(ws);
    }
    changed(false);
  }
  return { track, prune };
}

export function commentarySchedule(
  recent: Ball[],
  write: (b: Ball) => Promise<void>,
  background: (work: Promise<void>) => void,
) {
  let active = false,
    catchingUp = false;
  const attempted = new WeakSet<Ball>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function needed(b: Ball) {
    return !attempted.has(b) && b.commentary === describe(b);
  }
  async function generate(b: Ball) {
    attempted.add(b);
    await write(b);
  }
  async function catchUp() {
    if (catchingUp || !active) return;
    catchingUp = true;
    try {
      // Keep at most one historical request in flight alongside live balls.
      const last = recent.at(-1);
      if (!last) return;
      for (const b of recent.slice(-3).reverse()) {
        if (!active || recent.at(-1)!.seq - b.seq >= 12) break;
        if (b.cycle !== last.cycle || b.innings !== last.innings || !needed(b))
          continue;
        await generate(b);
      }
    } finally {
      catchingUp = false;
    }
  }
  return {
    setActive(value: boolean) {
      if (active === value) return;
      active = value;
      clearTimeout(timer);
      if (active) timer = setTimeout(() => background(catchUp()), 500);
    },
    live(b: Ball) {
      if (active && needed(b)) background(generate(b));
    },
  };
}

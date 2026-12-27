import { useEffect, useState, useRef, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound, LogOut, Mail, Trash2, X } from "lucide-react";
import { api } from "./live";
import "./account.css";

type User = { id: number; role: string; email: string; name: string };
type Session = { token: string; user: User };
type Provider = "google" | "github" | "email";
type Options = {
  url?: string;
  key?: string;
  providers: Provider[];
  unavailable?: boolean;
};
const callback = new URLSearchParams(location.search);
const code = callback.get("code");
const providerError = callback.has("error");
if (code || providerError)
  window.history.replaceState(null, "", location.pathname);
const supportsPasskeys =
  window.isSecureContext &&
  !!window.PublicKeyCredential &&
  location.hostname !== "127.0.0.1";
const reason = (error: unknown) =>
  error instanceof Error
    ? error.name === "NotAllowedError"
      ? "Passkey request cancelled or timed out."
      : error.message
    : "Could not complete sign-in.";
function remember(s: Session) {
  sessionStorage.setItem("token", s.token);
  sessionStorage.setItem("user", s.user.name);
}
export function forget() {
  sessionStorage.removeItem("token");
  sessionStorage.removeItem("user");
}
async function providerClient(options: Options) {
  if (!options.url || !options.key)
    throw Error("Supabase sign-in is temporarily unavailable.");
  const { createClient } = await import("@supabase/supabase-js");
  // Carry only the PKCE verifier across redirects. OAuth access and refresh
  // tokens are kept in memory until the Krikbuzz session has been issued.
  const memory = new Map<string, string>();
  return createClient(options.url, options.key, {
    auth: {
      flowType: "pkce",
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: true,
      storageKey: "krikbuzz-pkce",
      storage: {
        getItem: (k) =>
          k.endsWith("-code-verifier")
            ? localStorage.getItem(k)
            : (memory.get(k) ?? null),
        setItem: (k, v) => {
          if (k.endsWith("-code-verifier")) localStorage.setItem(k, v);
          else memory.set(k, v);
        },
        removeItem: (k) => {
          memory.delete(k);
          if (k.endsWith("-code-verifier")) localStorage.removeItem(k);
        },
      },
    },
  });
}
type ProviderClient = Awaited<ReturnType<typeof providerClient>>;
export function useAccount() {
  const [name, user] = useState(sessionStorage.getItem("user"));
  const [open, show] = useState(!!code || providerError);
  useEffect(() => {
    const clear = () => {
      forget();
      user(null);
    };
    window.addEventListener("expired", clear);
    function refresh() {
      if (!sessionStorage.getItem("token") || !navigator.onLine) return;
      void api("/auth/me").catch(() => {});
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("expired", clear);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return { name, user, open, show };
}
let handled = false;
export function Account({
  name,
  close,
  success,
  logout,
}: {
  name: string | null;
  close: () => void;
  success: (name: string) => void;
  logout: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, switchMode] = useState<"login" | "signup" | "email" | "link">(
    "login",
  );
  const [error, setError] = useState(""),
    [busy, wait] = useState(false),
    [visible, reveal] = useState(false);
  const [notice, info] = useState(""),
    [options, configure] = useState<Options>({ providers: [] });
  const [profile, update] = useState<User | null>(null),
    [keys, list] = useState<{ id: string; created_at: string }[]>([]);
  const [link, setLink] = useState(false);
  const pending = useRef<{
    accessToken: string;
    client: ProviderClient;
  } | null>(null);
  const account = !!name && !link;
  function finish(result: Session) {
    remember(result);
    success(result.user.name);
  }
  async function attempt(fn: () => Promise<void>) {
    setError("");
    info("");
    wait(true);
    try {
      await fn();
    } catch (e) {
      setError(reason(e));
    } finally {
      wait(false);
    }
  }
  async function exchange(password?: string) {
    const active = pending.current;
    if (!active) throw Error("Sign-in expired. Please try again.");
    const r = await fetch("/api/auth/supabase", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accessToken: active.accessToken, password }),
    });
    const result = await r.json();
    if (result.needsPassword) {
      setLink(true);
      switchMode("link");
      return;
    }
    if (!r.ok) throw Error(result.error || "Sign-in failed.");
    finish(result);
  }
  async function loadKeys() {
    const r = await api("/auth/passkeys");
    list(r.keys);
  }
  useEffect(() => {
    dialog.current?.showModal();
    if (!handled && (code || providerError)) {
      handled = true;
      void attempt(async () => {
        if (providerError || !code)
          throw Error("Sign-in was cancelled or the link expired.");
        const client = await providerClient(await api("/auth/options"));
        const { data, error } = await client.auth.exchangeCodeForSession(code);
        if (error || !data.session)
          throw Error(
            "Open a fresh link in the same browser and on the same site where you started.",
          );
        pending.current = { accessToken: data.session.access_token, client };
        await exchange();
      });
    } else if (name) {
      void attempt(async () => {
        update((await api("/auth/me")).user);
        await loadKeys();
      });
    } else {
      void api("/auth/options")
        .then(configure)
        .catch(() => configure({ providers: [], unavailable: true }));
    }
    return () => {
      if (pending.current)
        void pending.current.client.auth
          .signOut({ scope: "local" })
          .catch(() => {});
    };
  }, [name]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.currentTarget));
    await attempt(async () => {
      if (mode === "link") return exchange(String(input.password));
      if (mode === "email") {
        const client = await providerClient(options);
        const { error } = await client.auth.signInWithOtp({
          email: String(input.email).trim(),
          options: { emailRedirectTo: location.origin + "/" },
        });
        if (error)
          throw Error(
            "The email provider could not send a link. Try your password or contact the match host.",
          );
        info("Check your inbox and open the link in this browser.");
        return;
      }
      finish(await api("/auth/" + mode, input));
    });
  }
  function social(provider: "google" | "github") {
    void attempt(async () => {
      const client = await providerClient(options);
      const { error } = await client.auth.signInWithOAuth({
        provider,
        options: { redirectTo: location.origin + "/" },
      });
      if (error) throw error;
    });
  }
  function passkey(register: boolean) {
    void attempt(async () => {
      const path = "/auth/passkeys/" + (register ? "register" : "login");
      const { id, options } = await api(path + "/options", {});
      const { startRegistration, startAuthentication } =
        await import("@simplewebauthn/browser");
      const response = register
        ? await startRegistration({ optionsJSON: options })
        : await startAuthentication({ optionsJSON: options });
      const result = await api(path + "/verify", { id, response });
      if (!register) return finish(result);
      await loadKeys();
      info("Passkey added. Use it next time you sign in.");
    });
  }
  function signOut(all = false) {
    void attempt(async () => {
      try {
        await api("/auth/logout", { all });
      } catch (e) {
        if (all) throw e;
      }
      logout();
      close();
    });
  }
  function change(next: typeof mode) {
    switchMode(next);
    setError("");
    info("");
    reveal(false);
  }
  const signup = mode === "signup";
  return (
    <dialog
      className="account"
      aria-labelledby="account-title"
      ref={dialog}
      onCancel={close}
    >
      <h2 id="account-title">
        {account
          ? "My account"
          : link
            ? "Link your account"
            : signup
              ? "Create account"
              : mode === "email"
                ? "Email sign-in"
                : "Sign in"}
        <button aria-label="Close" onClick={close}>
          <X size={20} />
        </button>
      </h2>
      {account ? (
        <div className="accountBody">
          <div className="who">
            <span>{name?.slice(0, 1).toUpperCase()}</span>
            <div>
              <b>{name}</b>
              <small>{profile?.email}</small>
            </div>
          </div>
          {supportsPasskeys ? (
            <button
              className="alt"
              disabled={busy}
              onClick={() => passkey(true)}
            >
              <KeyRound size={17} />
              Add a passkey
            </button>
          ) : (
            <small>
              Passkeys need a supported browser on HTTPS or localhost.
            </small>
          )}
          {keys.map((k, i) => (
            <button
              key={k.id}
              disabled={busy}
              className="removeKey"
              onClick={() =>
                attempt(async () => {
                  await api("/auth/passkeys/remove", { id: k.id });
                  await loadKeys();
                })
              }
            >
              Remove passkey {keys.length - i} ·{" "}
              {new Date(k.created_at).toLocaleDateString()} <Trash2 size={15} />
            </button>
          ))}
          <button className="primary" disabled={busy} onClick={() => signOut()}>
            <LogOut size={16} />
            Sign out
          </button>
          <button
            className="textAction"
            disabled={busy}
            onClick={() => signOut(true)}
          >
            Sign out on all devices
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="accountBody">
          <p>
            {link
              ? "Confirm your Krikbuzz password to keep your existing predictions and profile."
              : signup
                ? "Make your predictions count and join the chat."
                : mode === "email"
                  ? "Get a one-time link to sign in or create a fan account."
                  : "Pick the next over and join the conversation."}
          </p>
          {mode === "login" && (
            <>
              {location.hostname === "127.0.0.1" &&
              options.providers.length > 0 ? (
                <a
                  className="textAction"
                  href={"http://localhost:" + location.port + "/"}
                >
                  Open localhost for email links and passkeys
                </a>
              ) : (
                <>
                  {options.providers.includes("google") && (
                    <button
                      className="alt"
                      type="button"
                      disabled={busy}
                      onClick={() => social("google")}
                    >
                      Continue with Google
                    </button>
                  )}
                  {options.providers.includes("github") && (
                    <button
                      className="alt"
                      type="button"
                      disabled={busy}
                      onClick={() => social("github")}
                    >
                      Continue with GitHub
                    </button>
                  )}
                  {supportsPasskeys && (
                    <button
                      className="alt"
                      type="button"
                      disabled={busy}
                      onClick={() => passkey(false)}
                    >
                      <KeyRound size={17} />
                      Sign in with a passkey
                    </button>
                  )}
                  {options.providers.includes("email") && (
                    <button
                      type="button"
                      className="alt"
                      disabled={busy}
                      onClick={() => change("email")}
                    >
                      <Mail size={17} />
                      Email me a link
                    </button>
                  )}
                </>
              )}
              {options.unavailable && (
                <small>
                  Other sign-in options are temporarily unavailable.
                </small>
              )}
              {(supportsPasskeys || options.providers.length > 0) && (
                <div className="divide">or use a password</div>
              )}
            </>
          )}
          {signup && (
            <label>
              Display name
              <input
                name="name"
                required
                autoComplete="nickname"
                maxLength={50}
                placeholder="Display name"
              />
            </label>
          )}
          {!link && (
            <label>
              Email
              <input
                required
                type="email"
                name="email"
                autoComplete="email"
                placeholder="Email"
                maxLength={254}
              />
            </label>
          )}
          {mode !== "email" && (
            <label>
              Password
              <div className="password">
                <input
                  required
                  name="password"
                  type={visible ? "text" : "password"}
                  placeholder="Password · 6+ characters"
                  minLength={6}
                  maxLength={72}
                  autoComplete={signup ? "new-password" : "current-password"}
                />
                <button
                  type="button"
                  aria-label={visible ? "Hide password" : "Show password"}
                  onClick={() => reveal(!visible)}
                >
                  {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </label>
          )}
          <button className="primary" disabled={busy}>
            {busy
              ? "Please wait…"
              : signup
                ? "Create account"
                : link
                  ? "Confirm and link"
                  : mode === "email"
                    ? "Send sign-in link"
                    : "Sign in"}
          </button>
          {!link && (
            <button
              type="button"
              className="textAction"
              disabled={busy}
              onClick={() => change(mode === "login" ? "signup" : "login")}
            >
              {signup
                ? "Already a fan? Sign in"
                : mode === "email"
                  ? "Back to sign in"
                  : "New here? Create account"}
            </button>
          )}
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  );
}

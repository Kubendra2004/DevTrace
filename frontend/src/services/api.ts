import { QueryClient } from "@tanstack/react-query";

export const cache = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 5000, refetchOnWindowFocus: true },
    mutations: { retry: false },
  },
});
export type Session = { access_token: string; email: string };

const DEMO_KEY = "devtrace-demo-mode";
export function isDemoMode(): boolean {
  if (import.meta.env.MODE === "pages") return true;
  if (
    typeof URLSearchParams !== "undefined" &&
    typeof location !== "undefined"
  ) {
    try {
      if (new URLSearchParams(location.search).has("demo")) return true;
    } catch {}
  }
  try {
    return localStorage.getItem(DEMO_KEY) === "1";
  } catch {
    return false;
  }
}

export function enableDemoMode() {
  try {
    localStorage.setItem(DEMO_KEY, "1");
  } catch {}
}

export function disableDemoMode() {
  try {
    localStorage.removeItem(DEMO_KEY);
  } catch {}
}

let demoModule: typeof import("./api.demo") | null = null;
async function getDemoApi() {
  if (!demoModule) demoModule = await import("./api.demo");
  return demoModule;
}

// --- Real (backend) implementation ---
let session: Session | null = null;
let refreshTask: Promise<Session | null> | null = null;
let initialized = false;
const listeners = new Set<() => void>();
export const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
export const getSession = () => session;
export function setSession(next: Session | null) {
  if (session?.email !== next?.email) cache.clear();
  session = next;
  initialized = true;
  listeners.forEach((fn) => fn());
}
export async function restore() {
  if (!refreshTask)
    refreshTask = (async () => {
      const refresh = async () => {
        const res = await fetch("/api/v1/auth/refresh", { method: "POST" });
        if (res.status === 401) {
          setSession(null);
          return null;
        }
        if (!res.ok)
          throw Error("Could not reach the API. Start Uvicorn and try again.");
        const next: Session = await res.json();
        setSession(next);
        return next;
      };
      return navigator.locks
        ? navigator.locks.request("devtrace-refresh", refresh)
        : refresh();
    })().finally(() => {
      refreshTask = null;
    });
  return refreshTask;
}
export async function bootstrap() {
  if (isDemoMode()) {
    setSession({
      email: "demo@devtrace.example",
      access_token: "browser-demo",
    });
    return;
  }
  if (!initialized) await restore();
}
export async function realApi<T>(
  path: string,
  method = "GET",
  body?: unknown,
  again = true,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (session) headers.Authorization = "Bearer " + session.access_token;
  const res = await fetch("/api/v1" + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (
    res.status === 401 &&
    session &&
    again &&
    !path.startsWith("/auth/") &&
    (await restore())
  )
    return realApi<T>(path, method, body, false);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw Error(
      typeof data.detail === "string"
        ? data.detail
        : "The API could not complete this request.",
    );
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

// --- Public API: delegates to demo or real based on mode ---
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  again = true,
): Promise<T> {
  if (isDemoMode()) {
    const demo = await getDemoApi();
    return demo.api<T>(path, method, body);
  }
  return realApi<T>(path, method, body, again);
}
export const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const number = (value: number | null | undefined, suffix = "") =>
  value == null
    ? "—"
    : Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(value) +
      suffix;
export function objectField(text: string): Record<string, string> {
  if (!text.trim()) return {};
  const data = JSON.parse(text);
  if (
    !data ||
    Array.isArray(data) ||
    typeof data !== "object" ||
    Object.values(data).some((v) => typeof v !== "string")
  )
    throw Error("Headers must be a JSON object with string values.");
  return data;
}

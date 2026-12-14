import type {
  Answer,
  Analytics,
  Endpoint,
  Finding,
  HistoryEntry,
  Incident,
  IncidentDetail,
  Metrics,
  Page,
  Project,
  Report,
  Run,
  Session,
} from "../types/domain";

const STORAGE_KEY = "devtrace-demo";
type DemoStore = {
  session: Session | null;
  projects: Project[];
  endpoints: Endpoint[];
  history: HistoryEntry[];
  results: Run[];
  incidents: Incident[];
  reports: Record<string, Report>;
};

function emptyStore(): DemoStore {
  return {
    session: null,
    projects: [],
    endpoints: [],
    history: [],
    results: [],
    incidents: [],
    reports: {},
  };
}

function loadStore(): DemoStore {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    return JSON.parse(raw) as DemoStore;
  } catch {
    return emptyStore();
  }
}

function saveStore(store: DemoStore) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function slugify(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "");
}

function uid() {
  return crypto.randomUUID?.() || Math.random().toString(36).slice(2);
}

function now() {
  return Date.now() / 1000;
}

const API_DELAY = 400;

function delay() {
  return new Promise((resolve) => setTimeout(resolve, API_DELAY));
}

function page<T>(items: T[], limit = 50, cursor?: string | null) {
  let start = 0;
  if (cursor) {
    try {
      start = items.findIndex((_, i) => String(i) === cursor) + 1;
      if (start <= 0) start = 0;
    } catch {
      start = 0;
    }
  }
  const slice = items.slice(start, start + limit);
  const next = start + limit < items.length ? String(start) : null;
  return { items: slice, next };
}

export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
  again = true
): Promise<T> {
  await delay();
  const store = loadStore();
  const [base, ...rest] = path.split("/");
  const resource = rest.join("/");

  // --- Auth ---
  if (base === "auth") {
    if (resource === "register" && method === "POST") {
      const { email, password } = body as { email: string; password: string };
      if (store.session) throw new Error("Already signed in.");
      const session: Session = {
        access_token: "demo-token-" + uid(),
        email,
        expires_in: 600,
      };
      const next = { ...store, session };
      saveStore(next);
      return session as unknown as T;
    }
    if (resource === "login" && method === "POST") {
      const { email } = body as { email: string; password: string };
      const session: Session = {
        access_token: "demo-token-" + uid(),
        email,
        expires_in: 600,
      };
      const next = { ...store, session };
      saveStore(next);
      return session as unknown as T;
    }
    if (resource === "refresh" && method === "POST") {
      if (!store.session) throw new Error("Please sign in again.");
      return store.session as unknown as T;
    }
    if (resource === "logout" && method === "POST") {
      saveStore({ ...store, session: null });
      return undefined as unknown as T;
    }
    throw new Error("Unknown auth endpoint.");
  }

  if (!store.session) throw new Error("Please sign in.");

  // --- Projects ---
  if (base === "projects" && !resource) {
    if (method === "GET") {
      return page(store.projects, 50) as unknown as T;
    }
    if (method === "POST") {
      const { name, description } = body as Project;
      const project: Project = {
        id: uid(),
        name,
        description: description ?? "",
        created: now(),
      };
      saveStore({ ...store, projects: [...store.projects, project] });
      return project as unknown as T;
    }
    throw new Error("Method not allowed.");
  }

  if (base === "projects" && resource) {
    const [pid, sub] = resource.split("/");
    const project = store.projects.find((p) => p.id === pid);
    if (!project) throw new Error("Project not found.");

    if (!sub) {
      if (method === "GET") return project as unknown as T;
      if (method === "PATCH") {
        const updates = body as Partial<Project>;
        const updated = { ...project, ...updates };
        saveStore({
          ...store,
          projects: store.projects.map((p) => (p.id === pid ? updated : p)),
        });
        return updated as unknown as T;
      }
      if (method === "DELETE") {
        saveStore({
          ...store,
          projects: store.projects.filter((p) => p.id !== pid),
          endpoints: store.endpoints.filter((e) => e.project_id !== pid),
          history: store.history.filter((h) => h.project_id !== pid),
          results: store.results.filter((r) => {
            const ep = store.endpoints.find((e) => e.id === r.endpoint_id);
            return ep && ep.project_id !== pid;
          }),
          incidents: store.incidents.filter((i) => {
            const ep = store.endpoints.find((e) => e.id === i.endpoint_id);
            return ep && ep.project_id !== pid;
          }),
        });
        return undefined as unknown as T;
      }
      throw new Error("Method not allowed.");
    }

    if (sub === "endpoints") {
      if (method === "GET") {
        const eps = store.endpoints.filter((e) => e.project_id === pid);
        return page(eps, 50) as unknown as T;
      }
      if (method === "POST") {
        const data = body as Partial<Endpoint> & {
          preserve_headers?: boolean;
          headers?: Record<string, string>;
        };
        const endpoint: Endpoint = {
          id: uid(),
          project_id: pid,
          name: data.name ?? "",
          url: data.url ?? "",
          method: (data.method ?? "GET") as Endpoint["method"],
          expected: data.expected ?? 200,
          interval: data.interval ?? 60,
          timeout: data.timeout ?? 8,
          threshold_ms: data.threshold_ms ?? 1000,
          failures: data.failures ?? 3,
          active: data.active ?? true,
          health: "unknown",
          has_headers: Boolean(data.headers && Object.keys(data.headers).length),
        };
        saveStore({ ...store, endpoints: [...store.endpoints, endpoint] });
        return endpoint as unknown as T;
      }
      throw new Error("Method not allowed.");
    }

    if (sub === "endpoints" && resource.split("/").length >= 3) {
      const eid = resource.split("/")[2];
      const endpoint = store.endpoints.find((e) => e.id === eid);
      if (!endpoint || endpoint.project_id !== pid)
        throw new Error("Endpoint not found.");

      if (method === "GET") return endpoint as unknown as T;
      if (method === "PUT") {
        const updates = body as Partial<Endpoint>;
        const updated = { ...endpoint, ...updates };
        saveStore({
          ...store,
          endpoints: store.endpoints.map((e) => (e.id === eid ? updated : e)),
        });
        return updated as unknown as T;
      }
      if (method === "DELETE") {
        saveStore({
          ...store,
          endpoints: store.endpoints.filter((e) => e.id !== eid),
          results: store.results.filter((r) => r.endpoint_id !== eid),
          incidents: store.incidents.filter((i) => i.endpoint_id !== eid),
        });
        return undefined as unknown as T;
      }
      if (method === "POST" && resource.endsWith("/check")) {
        const result: Run = {
          id: uid(),
          endpoint_id: eid,
          host: new URL(endpoint.url).hostname,
          method: endpoint.method,
          created: now(),
          status: 200,
          latency: 45,
          size: 128,
          health: "operational",
        };
        saveStore({ ...store, results: [result, ...store.results] });
        return { result_id: result.id } as unknown as T;
      }
      throw new Error("Method not allowed.");
    }

    if (sub === "playground" && resource.endsWith("/execute") && method === "POST") {
      const exec = body as {
        url: string;
        method: string;
        query?: [string, string][];
        headers?: Record<string, string>;
        body?: string;
        body_type?: string;
        bearer?: string;
        timeout?: number;
      };
      const answer: Answer = {
        id: uid(),
        host: new URL(exec.url).hostname,
        method: exec.method,
        created: now(),
        status: 200,
        latency: 60,
        size: 200,
        body: `{"ok":true,"echo":${JSON.stringify(exec.body ?? "")}}`,
        headers: { "content-type": "application/json" },
        diagnostic: null,
      };
      const entry: HistoryEntry = {
        id: answer.id,
        project_id: pid,
        method: answer.method,
        host: answer.host,
        status: answer.status,
        created: answer.created,
        latency: answer.latency,
        size: answer.size,
      };
      saveStore({ ...store, history: [entry, ...store.history] });
      return answer as unknown as T;
    }

    if (sub === "history") {
      if (method === "GET") {
        const entries = store.history.filter((h) => h.project_id === pid);
        return page(entries, 50) as unknown as T;
      }
      throw new Error("Method not allowed.");
    }

    if (sub === "analytics") {
      if (method === "GET") {
        const analytics: Analytics = {
          total: store.endpoints.filter((e) => e.project_id === pid).length,
          health: {
            operational: 0,
            degraded: 0,
            down: 0,
            unknown: store.endpoints.filter(
              (e) => e.project_id === pid
            ).length,
          },
          checks: 0,
          uptime: null,
          success_rate: null,
          failure_rate: null,
          average: null,
          p95: null,
          active_incidents: 0,
          series: [],
        };
        return analytics as unknown as T;
      }
      throw new Error("Method not allowed.");
    }

    if (sub === "incidents") {
      if (method === "GET") {
        const incs = store.incidents.filter((i) => {
          const ep = store.endpoints.find((e) => e.id === i.endpoint_id);
          return ep && ep.project_id === pid;
        });
        return page(incs, 50) as unknown as T;
      }
      throw new Error("Method not allowed.");
    }

    if (sub === "incidents" && resource.split("/").length >= 3) {
      const iid = resource.split("/")[2];
      const incident = store.incidents.find((i) => i.id === iid);
      if (!incident) throw new Error("Incident not found.");
      if (method === "GET") {
        const detail: IncidentDetail = {
          ...incident,
          duration: 0,
          events: [],
        };
        return detail as unknown as T;
      }
      throw new Error("Method not allowed.");
    }

    if (sub === "diagnostics" && resource.split("/").length >= 3) {
      const did = resource.split("/")[2];
      if (method === "GET") {
        const report = store.reports[did];
        if (!report) throw new Error("Report not found.");
        return report as unknown as T;
      }
      throw new Error("Method not allowed.");
    }

    throw new Error("Unknown endpoint.");
  }

  throw new Error("Unknown API path.");
}

export const cache = {
  invalidateQueries: () => {},
  clear: () => {},
};

export const getSession = () => {
  try {
    return (loadStore().session as Session) ?? null;
  } catch {
    return null;
  }
};

export const setSession = (session: Session | null) => {
  const store = loadStore();
  saveStore({ ...store, session });
};

export const subscribe = () => () => {};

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

export function resetDemo() {
  localStorage.removeItem(STORAGE_KEY);
}

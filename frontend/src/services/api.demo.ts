import type {
  Answer,
  Endpoint,
  HistoryEntry,
  Incident,
  Metrics,
  Project,
  Report,
  Run,
} from "../types/domain";

const key = "devtrace-demo";
type Store = {
  projects: Project[];
  endpoints: Endpoint[];
  history: HistoryEntry[];
  results: Run[];
  incidents: Incident[];
  reports: Record<string, Report>;
};
function load(): Store {
  const raw = localStorage.getItem(key);
  if (raw) return JSON.parse(raw);
  return {
    projects: [],
    endpoints: [],
    history: [],
    results: [],
    incidents: [],
    reports: {},
  };
}
function save(store: Store) {
  localStorage.setItem(key, JSON.stringify(store));
}
function uid() {
  return crypto.randomUUID();
}
function now() {
  return Date.now() / 1000;
}
function page<T>(items: T[], params: URLSearchParams) {
  const offset = Number(params.get("cursor")) || 0;
  const end = offset + (Number(params.get("limit")) || 50);
  return {
    items: items.slice(offset, end),
    next: end < items.length ? String(end) : null,
  };
}
function analyze(
  store: Store,
  endpoints: Endpoint[],
  params: URLSearchParams,
): Metrics {
  const ids = new Set(endpoints.map((ep) => ep.id));
  const start = Number(params.get("start") ?? 0);
  const end = Number(params.get("end") ?? now());
  const samples = store.results.filter(
    (r) => ids.has(r.endpoint_id!) && r.created >= start && r.created < end,
  );
  const health: Record<string, number> = {
    operational: 0,
    degraded: 0,
    unknown: 0,
    down: 0,
  };
  for (const ep of endpoints) health[ep.health]++;
  const checks = samples.length;
  const success = samples.filter((r) => r.health === "operational").length;
  const rate = checks ? (success / checks) * 100 : null;
  const latencies = samples.map((r) => r.latency).sort((a, b) => a - b);
  const pos = (checks - 1) * 0.95;
  const p95 = checks
    ? latencies[Math.floor(pos)] +
      (latencies[Math.ceil(pos)] - latencies[Math.floor(pos)]) *
        (pos - Math.floor(pos))
    : null;
  return {
    total: ids.size,
    health,
    checks,
    uptime: rate,
    success_rate: rate,
    failure_rate: rate === null ? null : 100 - rate,
    average: checks ? latencies.reduce((a, b) => a + b, 0) / checks : null,
    p95,
    active_incidents: store.incidents.filter(
      (i) => ids.has(i.endpoint_id) && !i.resolved,
    ).length,
    series: samples
      .reverse()
      .map((r) => ({ time: r.created, latency: r.latency, checks: 1 })),
  };
}
function run(store: Store, ep: Endpoint) {
  if (!ep.active) throw Error("Resume this endpoint before checking it.");
  const status = new URL(ep.url).pathname.endsWith("/unavailable") ? 503 : 200;
  const created = now();
  const previous = store.results.filter((row) => row.endpoint_id === ep.id);
  const failed = status !== ep.expected;
  const latency = 40 + (previous.length % 5) * 8;
  const slow = latency > ep.threshold_ms;
  const down =
    failed &&
    previous.length >= ep.failures - 1 &&
    previous.slice(0, ep.failures - 1).every((r) => r.status !== ep.expected);
  ep.health = down ? "down" : failed || slow ? "degraded" : "operational";
  const result: Run = {
    id: uid(),
    endpoint_id: ep.id,
    host: new URL(ep.url).hostname,
    method: ep.method,
    created,
    status,
    latency,
    size: 2,
    health: ep.health,
  };
  const symptom = failed
    ? "Unexpected simulated status"
    : "Simulated latency above threshold";
  if (failed || slow) {
    result.report_id = uid();
    store.reports[result.report_id] = {
      symptom,
      severity: failed ? "error" : "warning",
      evidence: {
        simulated: true,
        http_status: status,
        expected_status: ep.expected,
        elapsed_ms: latency,
      },
      possible_causes: [
        failed
          ? "The sample route returns a different status."
          : "The configured limit may be too low.",
      ],
      steps: ["Compare the sample response with the monitor settings."],
    };
  }
  const incident = store.incidents.find(
    (i) => i.endpoint_id === ep.id && !i.resolved,
  );
  if (down && !incident) {
    store.incidents.unshift({
      id: uid(),
      endpoint: ep.name,
      endpoint_id: ep.id,
      opened: created,
      resolved: null,
      reason: symptom,
      events: [{ id: uid(), message: symptom, created }],
    });
  } else if (incident && ep.health === "operational") {
    incident.resolved = created;
    incident.events?.push({
      id: uid(),
      created,
      message: "Simulated recovery",
    });
  }
  store.results.unshift(result);
  save(store);
  return { result_id: result.id };
}
function removeEndpoints(store: Store, ids: Set<string>) {
  store.endpoints = store.endpoints.filter((ep) => !ids.has(ep.id));
  store.incidents = store.incidents.filter((i) => !ids.has(i.endpoint_id));
  store.results = store.results.filter((row) => {
    if (!ids.has(row.endpoint_id!)) return true;
    if (row.report_id) delete store.reports[row.report_id];
    return false;
  });
}
function demoUrl(value: string) {
  const parsed = new URL(value);
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password
  )
    throw Error("Use an HTTP(S) sample URL without credentials.");
  return parsed;
}
function dispatch(path: string, method: string, body: unknown) {
  const { pathname, searchParams } = new URL(path, location.origin);
  const [root, pid, sub, id, action] = pathname.slice(1).split("/");
  if (root !== "projects") throw Error("This action requires the local app.");
  const store = load();
  if (!pid) {
    if (method === "GET") return page(store.projects, searchParams);
    if (method === "POST") {
      const { name, description } = body as Project;
      const project = { id: uid(), name, description, created: now() };
      store.projects.unshift(project);
      save(store);
      return project;
    }
  }
  const project = store.projects.find((p) => p.id === pid);
  if (!project) throw Error("Project not found.");
  const endpoints = store.endpoints.filter((ep) => ep.project_id === pid);
  const ids = new Set(endpoints.map((ep) => ep.id));
  if (!sub) {
    if (method === "GET") return project;
    if (method === "PATCH") {
      const { name, description } = body as Project;
      Object.assign(project, { name, description });
      save(store);
      return project;
    }
    if (method === "DELETE") {
      store.projects = store.projects.filter((p) => p.id !== pid);
      store.history = store.history.filter((h) => h.project_id !== pid);
      removeEndpoints(store, ids);
      save(store);
      return;
    }
  }
  if (sub === "endpoints") {
    const ep = endpoints.find((e) => e.id === id);
    if (id && !ep) throw Error("Endpoint not found.");
    if (ep && action === "check" && method === "POST") return run(store, ep);
    if (ep && action === "results")
      return page(
        store.results.filter((r) => r.endpoint_id === id),
        searchParams,
      );
    if (method === "GET") return ep ?? page(endpoints, searchParams);
    if (method === "DELETE" && ep) {
      removeEndpoints(store, new Set([ep.id]));
      save(store);
      return;
    }
    if ((method === "POST" && !id) || (method === "PUT" && ep)) {
      const data = body as Endpoint;
      const url = demoUrl(data.url);
      const next: Endpoint = {
        id: ep?.id ?? uid(),
        project_id: pid,
        name: data.name,
        url: url.origin + url.pathname,
        method: data.method,
        expected: data.expected,
        interval: data.interval,
        timeout: data.timeout,
        threshold_ms: data.threshold_ms,
        failures: data.failures,
        active: data.active,
        health: ep?.health ?? "unknown",
        has_headers: false,
      };
      if (ep) Object.assign(ep, next);
      else store.endpoints.unshift(next);
      save(store);
      return next;
    }
  }
  if (sub === "playground" && id === "execute" && method === "POST") {
    const input = body as { method: string; url: string; body?: string };
    const url = demoUrl(input.url);
    const content = JSON.stringify({
      simulated: true,
      method: input.method,
      body: input.body ?? "",
    });
    const row: HistoryEntry = {
      id: uid(),
      project_id: pid,
      host: url.hostname,
      method: input.method,
      status: 200,
      created: now(),
      latency: 60,
      size: new TextEncoder().encode(content).length,
    };
    store.history.unshift(row);
    save(store);
    return {
      ...row,
      body: content,
      headers: { "content-type": "application/json" },
      diagnostic: null,
    } satisfies Answer;
  }
  if (sub === "history")
    return page(
      store.history.filter((h) => h.project_id === pid),
      searchParams,
    );
  if (sub === "analytics") return analyze(store, endpoints, searchParams);
  if (sub === "incidents") {
    const incidents = store.incidents.filter((i) => ids.has(i.endpoint_id));
    if (id) {
      const item = incidents.find((i) => i.id === id);
      if (!item) throw Error("Incident not found.");
      return { ...item, duration: (item.resolved ?? now()) - item.opened };
    }
    const status = searchParams.get("status");
    return page(
      incidents.filter(
        (i) =>
          !status ||
          status === "all" ||
          (status === "open" ? !i.resolved : !!i.resolved),
      ),
      searchParams,
    );
  }
  if (
    sub === "diagnostics" &&
    store.results.some((r) => ids.has(r.endpoint_id!) && r.report_id === id)
  )
    return store.reports[id];
  throw Error("This operation requires the local app.");
}
export async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  return dispatch(path, method, body) as T;
}

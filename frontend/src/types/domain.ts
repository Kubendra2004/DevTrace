export type Project = {
  id: string;
  name: string;
  description: string;
  created: number;
};
export type Endpoint = {
  id: string;
  name: string;
  url: string;
  method: string;
  expected: number;
  interval: number;
  timeout: number;
  threshold_ms: number;
  failures: number;
  active: boolean;
  health: string;
  has_headers: boolean;
};
export type Report = {
  symptom: string;
  severity: string;
  evidence: Record<string, unknown>;
  possible_causes: string[];
  steps: string[];
};
export type Run = {
  id: string;
  host: string;
  method: string;
  created: number;
  status: number | null;
  latency: number;
  size: number;
  report_id?: string;
  health?: string;
};
export type Answer = Run & {
  body: string;
  headers: Record<string, string>;
  diagnostic: Report | null;
};
export type Incident = {
  id: string;
  endpoint: string;
  endpoint_id: string;
  opened: number;
  resolved: number | null;
  reason: string;
  duration?: number;
  events?: { id: string; message: string; created: number }[];
};
export type Metrics = {
  total: number;
  health: Record<string, number>;
  checks: number;
  uptime: number | null;
  average: number | null;
  p95: number | null;
  failure_rate: number | null;
  success_rate: number | null;
  active_incidents: number;
  series: { time: number; latency: number; checks: number }[];
};
export type Page<T> = { items: T[]; next: string | null };

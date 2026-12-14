import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  Badge,
  Button,
  Empty,
  ErrorBox,
  Loading,
  Modal,
} from "../components/ui";
import { api, number, when } from "../services/api";
import type { Page, Report, Run, Incident } from "../types/domain";

export function Records<T>({
  path,
  empty,
  children,
}: {
  path: string;
  empty: string;
  children: (rows: T[]) => ReactNode;
}) {
  const q = useInfiniteQuery({
    queryKey: ["pages", path],
    queryFn: ({ pageParam }) =>
      api<Page<T>>(
        path +
          (path.includes("?") ? "&" : "?") +
          "limit=25" +
          (pageParam ? "&cursor=" + encodeURIComponent(pageParam) : ""),
      ),
    initialPageParam: "",
    getNextPageParam: (last) => last.next ?? undefined,
    refetchInterval:
      path.endsWith("/endpoints") || path.includes("/incidents?")
        ? 10000
        : false,
  });
  if (q.isPending) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} />;
  const rows = q.data.pages.flatMap((p) => p.items);
  return (
    <>
      {rows.length ? children(rows) : <Empty title={empty} />}{" "}
      {q.hasNextPage && (
        <Button
          disabled={q.isFetchingNextPage}
          onClick={() => q.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </>
  );
}
export function Findings({ report }: { report: Report }) {
  return (
    <div className="findings">
      <Badge value={report.severity} />
      <h3>{report.symptom}</h3>
      <h4>Observed evidence</h4>
      <dl>
        {Object.entries(report.evidence)
          .filter(([, v]) => v != null)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k.replaceAll("_", " ")}</dt>
              <dd>{String(v)}</dd>
            </div>
          ))}
      </dl>
      <h4>Possible causes</h4>
      {report.possible_causes.map((s) => (
        <p key={s}>{s}</p>
      ))}
      <h4>Troubleshooting steps</h4>
      {report.steps.map((s) => (
        <p key={s}>{s}</p>
      ))}
    </div>
  );
}
function ReportDialog({ path, close }: { path: string; close: () => void }) {
  const q = useQuery({
    queryKey: ["report", path],
    queryFn: () => api<Report>(path),
  });
  return (
    <Modal title="Trace intelligence" close={close}>
      {q.data ? (
        <Findings report={q.data} />
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <Loading />
      )}
    </Modal>
  );
}
export function Runs({ base, endpoint }: { base: string; endpoint?: string }) {
  const [report, setReport] = useState("");
  return (
    <>
      <Records<Run>
        path={
          base + (endpoint ? "/endpoints/" + endpoint + "/results" : "/history")
        }
        empty={endpoint ? "No checks recorded yet" : "No requests sent yet"}
      >
        {(rows) => (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>{endpoint ? "Health" : "Destination"}</th>
                  <th>HTTP</th>
                  <th>Latency</th>
                  <th>Size</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{when(r.created)}</td>
                    <td>
                      {endpoint ? (
                        <Badge value={r.health!} />
                      ) : (
                        <>
                          <b className="method">{r.method}</b> {r.host}
                        </>
                      )}
                    </td>
                    <td>{r.status ?? "—"}</td>
                    <td>{number(r.latency, " ms")}</td>
                    <td>{number(r.size, " B")}</td>
                    <td>
                      {r.report_id ? (
                        <button
                          className="link"
                          onClick={() => setReport(r.report_id!)}
                        >
                          Diagnose
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Records>
      {report && (
        <ReportDialog
          path={base + "/diagnostics/" + report}
          close={() => setReport("")}
        />
      )}
    </>
  );
}
function Timeline({ path, close }: { path: string; close: () => void }) {
  const q = useQuery({
    queryKey: ["timeline", path],
    queryFn: () => api<Incident>(path),
  });
  return (
    <Modal title="Incident timeline" close={close}>
      {q.data ? (
        <>
          <h3>{q.data.endpoint}</h3>
          <p>
            {q.data.reason} · {number(q.data.duration, " s")}
          </p>
          <ol className="timeline">
            {q.data.events?.map((e) => (
              <li key={e.id}>
                <time>{when(e.created)}</time>
                <strong>{e.message}</strong>
              </li>
            ))}
          </ol>
        </>
      ) : q.error ? (
        <ErrorBox error={q.error} />
      ) : (
        <Loading />
      )}
    </Modal>
  );
}
export function IncidentList({ base }: { base: string }) {
  const [status, setStatus] = useState("all"),
    [selected, setSelected] = useState("");
  return (
    <>
      <div className="panelhead">
        <h2>Incident log</h2>
        <select
          aria-label="Incident status"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="all">All statuses</option>
          <option value="open">Open</option>
          <option value="resolved">Resolved</option>
        </select>
      </div>
      <Records<Incident>
        path={base + "/incidents?status=" + status}
        empty="No matching incidents"
      >
        {(rows) => (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Symptom</th>
                  <th>Opened</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.endpoint}</td>
                    <td>{r.reason}</td>
                    <td>{when(r.opened)}</td>
                    <td>
                      <Badge value={r.resolved ? "resolved" : "open"} />
                    </td>
                    <td>
                      <button
                        className="link"
                        onClick={() => setSelected(r.id)}
                      >
                        Timeline
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Records>
      {selected && (
        <Timeline
          path={base + "/incidents/" + selected}
          close={() => setSelected("")}
        />
      )}
    </>
  );
}

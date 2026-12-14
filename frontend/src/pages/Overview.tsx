import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Clock3, RadioTower, TriangleAlert } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api, number } from "../services/api";
import { Empty, ErrorBox, Loading, Panel } from "../components/ui";
import type { Metrics } from "../types/domain";

export default function Overview({ base }: { base: string }) {
  const [days, setDays] = useState(1);
  const q = useQuery({
    queryKey: ["metrics", base, days],
    queryFn: () => {
      const end = Date.now() / 1000;
      return api<Metrics>(
        base + "/analytics?start=" + (end - days * 86400) + "&end=" + end,
      );
    },
    refetchInterval: 30000,
  });
  if (q.error) return <ErrorBox error={q.error} />;
  if (!q.data) return <Loading />;
  const m = q.data;
  return (
    <>
      <div className="metrics">
        {(
          [
            ["Monitored endpoints", m.total, RadioTower],
            ["Availability", number(m.uptime, "%"), Activity],
            ["P95 latency", number(m.p95, " ms"), Clock3],
            ["Active incidents", m.active_incidents, TriangleAlert],
          ] as const
        ).map(([label, value, Icon]) => (
          <article key={label}>
            <div>
              <span>{label}</span>
              <Icon size={17} />
            </div>
            <strong>{value}</strong>
          </article>
        ))}
      </div>
      <div className="chartgrid">
        <Panel
          title="Response time"
          extra={
            <select
              aria-label="Analytics range"
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value={1}>Last 24 hours</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
          }
        >
          {m.series.length ? (
            <div className="chart">
              <ResponsiveContainer width="100%" height={225}>
                <AreaChart
                  data={m.series}
                  margin={{ left: 0, right: 18, top: 12, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--line)" />
                  <XAxis
                    dataKey="time"
                    minTickGap={32}
                    tickFormatter={(t) =>
                      new Date(t * 1000).toLocaleString(
                        undefined,
                        days === 1
                          ? { hour: "2-digit", minute: "2-digit" }
                          : { month: "short", day: "numeric" },
                      )
                    }
                  />
                  <YAxis width={52} unit="ms" />
                  <Tooltip
                    labelFormatter={(v) =>
                      new Date(Number(v) * 1000).toLocaleString()
                    }
                    contentStyle={{
                      background: "var(--panel)",
                      borderColor: "var(--line)",
                    }}
                  />
                  <Area
                    dataKey="latency"
                    name="Mean latency (ms)"
                    stroke="#eab45d"
                    fill="#d19b4225"
                    dot
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Empty title="Awaiting first measurement">
              Latency will appear here after a monitor completes a check.
            </Empty>
          )}
          <div className="statfoot">
            <span>{number(m.checks)} checks</span>
            <span>Mean {number(m.average, " ms")}</span>
          </div>
        </Panel>
        <Panel title="Endpoint health">
          <div className="healthlist">
            {Object.entries(m.health).map(([label, count]) => (
              <div key={label}>
                <span className={"badge " + label}>
                  <i />
                  {label}
                </span>
                <strong>{count}</strong>
              </div>
            ))}
          </div>
          <div className="statfoot">
            <span>Latest recorded state</span>
          </div>
        </Panel>
      </div>
      <Panel title="Check outcomes">
        <div className="outcomes">
          <div>
            <small>Success rate</small>
            <b>{number(m.success_rate, "%")}</b>
          </div>
          <div>
            <small>Failure rate</small>
            <b>{number(m.failure_rate, "%")}</b>
          </div>
          <div>
            <small>Sample size</small>
            <b>{number(m.checks)}</b>
          </div>
        </div>
      </Panel>
    </>
  );
}

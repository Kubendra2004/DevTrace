import { useState, type FormEvent } from "react";
import { Send } from "lucide-react";
import { api, cache, number, objectField } from "../services/api";
import { methods } from "../features/forms";
import { Findings } from "../features/data";
import { Button, Empty, ErrorBox, Panel } from "../components/ui";
import type { Answer } from "../types/domain";
export default function Playground({ base }: { base: string }) {
  const [result, setResult] = useState<Answer | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState("Body");
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const query = Array.from(
        new URLSearchParams(String(f.get("query"))).entries(),
      );
      const payload = {
        ...Object.fromEntries(f),
        headers: objectField(String(f.get("headers"))),
        query,
        timeout: Number(f.get("timeout")),
      };
      if (f.get("body_type") === "json" && f.get("body"))
        JSON.parse(String(f.get("body")));
      setResult(
        await api<Answer>(base + "/playground/execute", "POST", payload),
      );
      setTab("Body");
      void cache.invalidateQueries({ queryKey: ["pages"] });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  let body = result?.body ?? "";
  try {
    body = JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    /* Text responses are displayed verbatim. */
  }
  return (
    <div className="playgrid">
      <Panel title="Request builder">
        <form className="pad" onSubmit={send}>
          <div className="requestline">
            <label>
              Method
              <select name="method">
                {methods.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </label>
            <label>
              Request URL
              <input
                type="url"
                name="url"
                required
                placeholder="https://api.example.com/health"
              />
            </label>
          </div>
          <label>
            Query parameters
            <input name="query" placeholder="page=1&limit=10" />
          </label>
          <label>
            Headers (JSON)
            <textarea
              name="headers"
              placeholder='{"Accept": "application/json"}'
            />
          </label>
          <div className="formgrid">
            <label>
              Bearer token
              <input type="password" name="bearer" autoComplete="off" />
            </label>
            <label>
              Timeout (seconds)
              <input
                type="number"
                name="timeout"
                min="1"
                max="20"
                defaultValue="8"
                required
              />
            </label>
          </div>
          <label>
            Body format
            <select name="body_type">
              <option value="text">Plain text</option>
              <option value="json">JSON</option>
            </select>
          </label>
          <label>
            Request body
            <textarea name="body" rows={4} />
          </label>
          <ErrorBox error={error} />
          <Button variant="primary" disabled={busy}>
            <Send size={15} />
            {busy ? "Sending…" : "Send request"}
          </Button>
        </form>
      </Panel>
      <Panel title="Response">
        {!result ? (
          <Empty title={busy ? "Waiting for response" : "No response yet"}>
            Send a request to inspect its status, headers and body.
          </Empty>
        ) : (
          <div className="pad">
            <div className="responsemeta">
              <strong>{result.status ?? "No HTTP status"}</strong>
              <span>{number(result.latency, " ms")}</span>
              <span>{number(result.size, " B")}</span>
            </div>
            <div className="tabs">
              {[
                "Body",
                "Headers",
                ...(result.diagnostic ? ["Diagnosis"] : []),
              ].map((t) => (
                <button
                  key={t}
                  className={tab === t ? "selected" : ""}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            {tab === "Diagnosis" && result.diagnostic ? (
              <Findings report={result.diagnostic} />
            ) : (
              <pre>
                {tab === "Headers"
                  ? JSON.stringify(result.headers, null, 2)
                  : body || "Empty response body"}
              </pre>
            )}
          </div>
        )}
      </Panel>
    </div>
  );
}

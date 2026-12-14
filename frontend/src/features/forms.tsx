import { useState, type FormEvent } from "react";
import { Button, ErrorBox, Modal } from "../components/ui";
import { api, objectField } from "../services/api";
import type { Endpoint, Project } from "../types/domain";
export const methods = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
];
type Shared = {
  close: () => void;
  done: (message: string, id?: string) => void;
};
export function ProjectForm({
  project,
  close,
  done,
}: Shared & { project?: Project }) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    try {
      const saved = await api<Project>(
        project ? "/projects/" + project.id : "/projects",
        project ? "PATCH" : "POST",
        values,
      );
      done(project ? "Project updated" : "Project created", saved.id);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={project ? "Edit project" : "Create project"} close={close}>
      <form onSubmit={submit}>
        <label>
          Project name
          <input
            name="name"
            defaultValue={project?.name}
            maxLength={100}
            placeholder="Payments API"
            required
            autoFocus
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            defaultValue={project?.description}
            maxLength={1000}
            placeholder="What does this project monitor?"
          />
        </label>
        <ErrorBox error={error} />
        <Button variant="primary" disabled={busy}>
          {project ? "Save changes" : "Create project"}
        </Button>
      </form>
    </Modal>
  );
}
export function EndpointForm({
  endpoint: ep,
  p,
  close,
  done,
}: Shared & { endpoint?: Endpoint; p: string }) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const data: Record<string, unknown> = Object.fromEntries(f);
      for (const key of [
        "expected",
        "interval",
        "timeout",
        "threshold_ms",
        "failures",
      ])
        data[key] = Number(f.get(key));
      data.active = f.has("active");
      data.preserve_headers = f.has("preserve_headers");
      data.headers = objectField(String(f.get("headers")));
      await api(
        "/projects/" + p + "/endpoints" + (ep ? "/" + ep.id : ""),
        ep ? "PUT" : "POST",
        data,
      );
      done(ep ? "Endpoint updated" : "Endpoint added");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal title={ep ? "Edit endpoint" : "Add endpoint"} close={close}>
      <form onSubmit={submit}>
        <label>
          Endpoint name
          <input
            name="name"
            defaultValue={ep?.name}
            required
            maxLength={100}
            placeholder="Payments health"
            autoFocus
          />
        </label>
        <label>
          Public URL
          <input
            name="url"
            type="url"
            defaultValue={ep?.url}
            placeholder="https://api.example.com/health"
            required
          />
        </label>
        <div className="formgrid">
          <label>
            Method
            <select name="method" defaultValue={ep?.method}>
              {methods.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </label>
          {(
            [
              ["Expected status", "expected", ep?.expected ?? 200, 100, 599],
              ["Interval (seconds)", "interval", ep?.interval ?? 60, 15, 86400],
              ["Timeout (seconds)", "timeout", ep?.timeout ?? 8, 1, 20],
              [
                "Latency limit (ms)",
                "threshold_ms",
                ep?.threshold_ms ?? 1000,
                1,
                120000,
              ],
              [
                "Failures to open incident",
                "failures",
                ep?.failures ?? 3,
                1,
                20,
              ],
            ] as const
          ).map(([label, name, value, min, max]) => (
            <label key={name}>
              {label}
              <input
                name={name}
                type="number"
                min={min}
                max={max}
                defaultValue={value}
                required
              />
            </label>
          ))}
        </div>
        <label>
          Request headers (JSON)
          <textarea
            name="headers"
            spellCheck={false}
            placeholder='{"Accept": "application/json"}'
          />
        </label>
        {ep?.has_headers && (
          <label className="check">
            <input type="checkbox" name="preserve_headers" defaultChecked />
            Keep saved headers when blank
          </label>
        )}
        <label className="check">
          <input
            type="checkbox"
            name="active"
            defaultChecked={ep?.active ?? true}
          />
          Enable scheduled checks
        </label>
        <ErrorBox error={error} />
        <Button variant="primary" disabled={busy}>
          {ep ? "Save changes" : "Add endpoint"}
        </Button>
      </form>
    </Modal>
  );
}

import { lazy, Suspense, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  Boxes,
  ChevronRight,
  Clock3,
  ExternalLink,
  Folder,
  FolderOpen,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  Pencil,
  Play,
  Plus,
  RadioTower,
  RefreshCw,
  Settings2,
  Terminal,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import {
  api,
  cache,
  getSession,
  isDemoMode,
  setSession,
  when,
} from "../services/api";
import {
  Badge,
  Brand,
  Button,
  ErrorBox,
  Loading,
  Modal,
  Panel,
} from "../components/ui";
import { EndpointForm, ProjectForm } from "../features/forms";
import { IncidentList, Records, Runs } from "../features/data";
import type { Endpoint, Page, Project } from "../types/domain";
const Overview = lazy(() => import("./Overview"));
const Playground = lazy(() => import("./Playground"));
const links = [
  ["/", "Overview", LayoutDashboard],
  ["/projects", "Projects", FolderOpen],
  ["/endpoints", "Endpoints", RadioTower],
  ["/playground", "Playground", Terminal],
  ["/history", "History", History],
  ["/incidents", "Incidents", TriangleAlert],
  ["/settings", "Settings", Settings2],
] as const;
const descriptions: Record<string, string> = {
  Overview: "Availability, latency and incident activity.",
  Projects: "Organize endpoints and their monitoring history.",
  Endpoints: "Configure schedules and inspect individual checks.",
  Playground: "Build a request and inspect the live response.",
  History: "Review requests executed from the playground.",
  Incidents: "Investigate failures and track recovery.",
  Settings: "Manage your display preferences and local session.",
};
type Dialog =
  | { kind: "project"; project?: Project }
  | { kind: "endpoint"; ep?: Endpoint }
  | { kind: "checks"; ep: Endpoint }
  | { kind: "delete"; name: string; path: string };
export function Workspace() {
  const location = useLocation(),
    navigate = useNavigate();
  const title =
    links.find(([path]) => path === location.pathname)?.[1] ?? "Overview";
  const [p, setP] = useState(localStorage.getItem("devtrace-project") ?? ""),
    [compact, setCompact] = useState(false),
    [mobile, setMobile] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null),
    [notice, setNotice] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [theme, setTheme] = useState(
    localStorage.getItem("devtrace-theme") ?? "dark",
  );
  const q = useQuery({
    queryKey: ["projects"],
    queryFn: () => api<Page<Project>>("/projects?limit=100"),
  });
  const projects = q.data?.items ?? [],
    project = projects.find((x) => x.id === p) ?? projects[0],
    base = "/projects/" + (project?.id ?? "");
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("devtrace-theme", theme);
  }, [theme]);
  useEffect(() => {
    localStorage.setItem("devtrace-project", p);
  }, [p]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(""), 3500);
      return () => clearTimeout(t);
    }
  }, [notice]);
  useEffect(() => {
    setMobile(false);
    setDialog(null);
    setError("");
  }, [location.pathname]);
  function done(text: string, id?: string) {
    setDialog(null);
    setError("");
    if (id) setP(id);
    setNotice(text);
    void cache.invalidateQueries();
  }
  async function action(fn: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    try {
      await fn();
      done(message);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const newProject = () => setDialog({ kind: "project" }),
    newEndpoint = () => setDialog({ kind: "endpoint" });
  const start = (
    <section className="startcard">
      <div className="tileicon">
        <Boxes />
      </div>
      <h2>Create your first project</h2>
      <p>
        Group related APIs in a project to start monitoring their availability
        and response times.
      </p>
      <Button variant="primary" onClick={newProject}>
        <Plus size={16} />
        Create project
      </Button>
    </section>
  );
  const list = (
    <Panel
      title="Project directory"
      extra={<span className="count">{projects.length}</span>}
    >
      {projects.length ? (
        <div className="projectlist">
          {projects.map((item) => (
            <article key={item.id}>
              <div className="tileicon">
                <Folder />
              </div>
              <div className="grow">
                <h3>{item.name}</h3>
                <p>{item.description || "Created " + when(item.created)}</p>
              </div>
              <button
                className="icon"
                aria-label={"Edit " + item.name}
                onClick={() => setDialog({ kind: "project", project: item })}
              >
                <Pencil />
              </button>
              <button
                className="icon"
                aria-label={"Delete " + item.name}
                onClick={() =>
                  setDialog({
                    kind: "delete",
                    name: item.name,
                    path: "/projects/" + item.id,
                  })
                }
              >
                <Trash2 />
              </button>
              <button
                className="icon"
                aria-label={"Open " + item.name}
                onClick={() => {
                  setP(item.id);
                  navigate("/");
                }}
              >
                <ArrowUpRight />
              </button>
            </article>
          ))}
        </div>
      ) : (
        start
      )}
    </Panel>
  );
  const monitors = (
    <Panel title="Endpoint directory">
      <Records<Endpoint>
        path={base + "/endpoints"}
        empty="No endpoints configured"
      >
        {(rows) => (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Endpoint</th>
                  <th>Health</th>
                  <th>Schedule</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((ep) => (
                  <tr key={ep.id}>
                    <td>
                      <strong>{ep.name}</strong>
                      <small className="mono truncate">
                        {ep.method} {ep.url}
                      </small>
                    </td>
                    <td>
                      <Badge value={ep.active ? ep.health : "paused"} />
                    </td>
                    <td>{ep.interval} s</td>
                    <td>
                      <div className="tools">
                        <button
                          className="icon"
                          aria-label={"Check " + ep.name}
                          title="Run check"
                          disabled={!ep.active || busy}
                          onClick={() =>
                            action(
                              () =>
                                api(
                                  base + "/endpoints/" + ep.id + "/check",
                                  "POST",
                                ),
                              "Check completed",
                            )
                          }
                        >
                          <Play />
                        </button>
                        <button
                          className="icon"
                          aria-label={"Results for " + ep.name}
                          title="Check history"
                          onClick={() => setDialog({ kind: "checks", ep })}
                        >
                          <Clock3 />
                        </button>
                        <button
                          className="icon"
                          aria-label={"Edit " + ep.name}
                          title="Configure endpoint"
                          onClick={() => setDialog({ kind: "endpoint", ep })}
                        >
                          <Pencil />
                        </button>
                        <button
                          className="icon"
                          aria-label={"Delete " + ep.name}
                          title="Delete endpoint"
                          onClick={() =>
                            setDialog({
                              kind: "delete",
                              name: ep.name,
                              path: base + "/endpoints/" + ep.id,
                            })
                          }
                        >
                          <Trash2 />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Records>
    </Panel>
  );
  return (
    <div
      className={
        "shell" + (compact ? " compact" : "") + (mobile ? " mobile-open" : "")
      }
    >
      {mobile && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside>
        <Brand />
        <div className="navlabel">WORKSPACE</div>
        <nav>
          {links.map(([path, name, Icon]) => (
            <NavLink key={path} to={path} end title={name} aria-label={name}>
              <Icon size={18} />
              <span>{name}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidefoot">
          <a
            href={
              isDemoMode()
                ? "https://github.com/Kubendra2004/DevTrace/blob/main/ARCHITECTURE.md"
                : "/docs"
            }
            target="_blank"
            rel="noreferrer"
            title="API documentation"
          >
            <ExternalLink size={16} />
            <span>API documentation</span>
          </a>
          <button
            onClick={() => setCompact(!compact)}
            title="Toggle sidebar width"
          >
            <PanelLeftClose size={16} />
            <span>Collapse sidebar</span>
          </button>
        </div>
      </aside>
      <div className="work">
        <header className="topbar">
          <button
            className="icon mobiletoggle"
            aria-label="Open navigation"
            onClick={() => setMobile(true)}
          >
            <Menu />
          </button>
          <span className="crumb">Workspace</span>
          <ChevronRight size={14} />
          <strong>{title}</strong>
          <div className="spacer" />
          {projects.length > 0 && (
            <select
              aria-label="Current project"
              value={project?.id ?? ""}
              onChange={(e) => {
                setP(e.target.value);
                setDialog(null);
              }}
            >
              {projects.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          )}
          <button
            className="avatar"
            aria-label="Account settings"
            onClick={() => navigate("/settings")}
          >
            {getSession()?.email.charAt(0).toUpperCase()}
          </button>
        </header>
        <main className="content">
          <div className="pagehead">
            <div>
              <div className="eyebrow">
                <i />
                {project?.name ?? "LOCAL WORKSPACE"}
              </div>
              <h1>{title === "Overview" ? "Project overview" : title}</h1>
              <p>{descriptions[title]}</p>
            </div>
            <div className="actions">
              {title === "Overview" && project && (
                <Button
                  aria-label="Refresh dashboard"
                  onClick={() => {
                    void cache.invalidateQueries();
                    setNotice("Refreshing dashboard");
                  }}
                >
                  <RefreshCw size={15} />
                </Button>
              )}
              {title === "Projects" ? (
                <Button variant="primary" onClick={newProject}>
                  <Plus size={16} />
                  New project
                </Button>
              ) : project && (title === "Overview" || title === "Endpoints") ? (
                <Button variant="primary" onClick={newEndpoint}>
                  <Plus size={16} />
                  Add endpoint
                </Button>
              ) : null}
            </div>
          </div>
          <ErrorBox error={error} />
          {isDemoMode() && (
            <div className="demo-banner" role="status">
              <strong>Browser demo</strong> · Checks and requests are simulated.
              Use sample data only.{" "}
              <button
                className="link"
                onClick={() => {
                  if (
                    !window.confirm(
                      "Delete all demo projects and history in this browser?",
                    )
                  )
                    return;
                  localStorage.removeItem("devtrace-demo");
                  window.location.reload();
                }}
              >
                Reset demo data
              </button>
            </div>
          )}
          {q.error ? (
            <>
              <ErrorBox error={q.error} />
              <Button onClick={() => q.refetch()}>Retry</Button>
            </>
          ) : q.isPending ? (
            <Loading />
          ) : (
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route
                  path="/"
                  element={
                    project ? <Overview key={base} base={base} /> : start
                  }
                />
                <Route path="/projects" element={list} />
                <Route path="/endpoints" element={project ? monitors : start} />
                <Route
                  path="/playground"
                  element={
                    project ? <Playground key={base} base={base} /> : start
                  }
                />
                <Route
                  path="/history"
                  element={
                    project ? (
                      <Panel title="Request history">
                        <Runs key={base} base={base} />
                      </Panel>
                    ) : (
                      start
                    )
                  }
                />
                <Route
                  path="/incidents"
                  element={
                    project ? (
                      <section className="panel">
                        <IncidentList key={base} base={base} />
                      </section>
                    ) : (
                      start
                    )
                  }
                />
                <Route
                  path="/settings"
                  element={
                    <Panel title="Workspace settings">
                      <div className="settingsrow">
                        <div>
                          <h3>Appearance</h3>
                          <p>Choose a theme for this browser.</p>
                        </div>
                        <select
                          aria-label="Appearance"
                          value={theme}
                          onChange={(e) => setTheme(e.target.value)}
                        >
                          <option value="dark">Dark</option>
                          <option value="light">Light</option>
                        </select>
                      </div>
                      <div className="settingsrow">
                        <div>
                          <h3>Signed in as</h3>
                          <p>{getSession()?.email}</p>
                        </div>
                        {!isDemoMode() && (
                          <Button
                            disabled={busy}
                            onClick={() =>
                              action(async () => {
                                await api("/auth/logout", "POST");
                                setSession(null);
                              }, "Signed out")
                            }
                          >
                            <LogOut size={15} />
                            Sign out
                          </Button>
                        )}
                      </div>
                    </Panel>
                  }
                />
                <Route path="*" element={<Navigate replace to="/" />} />
              </Routes>
            </Suspense>
          )}
        </main>
        <footer>
          <Activity size={14} /> DevTrace{" "}
          <span>{isDemoMode() ? "Browser demo" : "Local workspace"}</span>
        </footer>
      </div>
      {dialog?.kind === "project" && (
        <ProjectForm
          project={dialog.project}
          close={() => setDialog(null)}
          done={done}
        />
      )}
      {dialog?.kind === "endpoint" && project && (
        <EndpointForm
          endpoint={dialog.ep}
          p={project.id}
          close={() => setDialog(null)}
          done={done}
        />
      )}
      {dialog?.kind === "checks" && (
        <Modal
          title={dialog.ep.name + " · Check history"}
          close={() => setDialog(null)}
        >
          <Runs base={base} endpoint={dialog.ep.id} />
        </Modal>
      )}
      {dialog?.kind === "delete" && (
        <Modal
          title={"Delete " + dialog.name + "?"}
          close={() => setDialog(null)}
        >
          <p>
            This permanently deletes the resource and its associated records.
          </p>
          <ErrorBox error={error} />
          <div className="actions">
            <Button onClick={() => setDialog(null)}>Cancel</Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() =>
                action(() => api(dialog.path, "DELETE"), "Deleted")
              }
            >
              Confirm delete
            </Button>
          </div>
        </Modal>
      )}
      {notice && (
        <div role="status" className="toast">
          {notice}
        </div>
      )}
    </div>
  );
}

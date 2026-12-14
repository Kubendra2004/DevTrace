import { useState, type FormEvent } from "react";
import {
  Activity,
  ArrowRight,
  AudioLines,
  ShieldCheck,
  Waypoints,
} from "lucide-react";
import { api, setSession, type Session } from "../services/api";
import { Brand, Button, ErrorBox } from "../components/ui";

export function Auth() {
  const [register, setRegister] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError("");
    try {
      setSession(
        await api<Session>(
          "/auth/" + (register ? "register" : "login"),
          "POST",
          Object.fromEntries(f),
        ),
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth">
      <div className="authbrand">
        <Brand />
      </div>
      <div className="authgrid">
        <section className="intro">
          <div className="eyebrow">
            <i />
            API MONITORING WORKSPACE
          </div>
          <h1>
            Monitor.
            <br />
            Debug.
            <br />
            <em>Understand.</em>
          </h1>
          <p>
            Test a request, follow endpoint health, and investigate incidents in
            one local workspace.
          </p>
          <div className="flow" aria-label="Request to check to diagnosis">
            <span>
              <Waypoints />
              Request
            </span>
            <b />
            <span>
              <Activity />
              Check
            </span>
            <b />
            <span>
              <AudioLines />
              Diagnosis
            </span>
          </div>
        </section>
        <section className="authform">
          <div className="tileicon">
            <ShieldCheck size={26} />
          </div>
          <h2>{register ? "Create your account" : "Welcome back"}</h2>
          <p>
            {register
              ? "Set up your local DevTrace workspace."
              : "Sign in to your DevTrace workspace."}
          </p>
          <form onSubmit={submit}>
            <label>
              Email address
              <input
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={register ? "new-password" : "current-password"}
                minLength={register ? 12 : 1}
                maxLength={128}
                placeholder={
                  register ? "At least 12 characters" : "Enter your password"
                }
                required
              />
            </label>
            <ErrorBox error={error} />
            <Button variant="primary" disabled={busy}>
              {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
              <ArrowRight size={16} />
            </Button>
          </form>
          <div className="switch">
            {register ? "Have an account?" : "New to DevTrace?"}{" "}
            <button
              className="link"
              onClick={() => {
                setRegister(!register);
                setError("");
              }}
            >
              {register ? "Sign in" : "Create an account"}
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}

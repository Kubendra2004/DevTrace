import { useEffect, useState, useSyncExternalStore } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import { bootstrap, cache, getSession, subscribe } from "./services/api";
import { Auth } from "./pages/Auth";
import { Workspace } from "./pages/Workspace";
import { Brand, Button, ErrorBox, Loading } from "./components/ui";
export function App() {
  const session = useSyncExternalStore(subscribe, getSession),
    [ready, setReady] = useState(false),
    [error, setError] = useState(""),
    [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError("");
    bootstrap()
      .then(() => {
        if (active) setReady(true);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  return (
    <QueryClientProvider client={cache}>
      <BrowserRouter>
        {ready ? (
          session ? (
            <Workspace />
          ) : (
            <Auth />
          )
        ) : (
          <main className="boot">
            <Brand />
            {error ? (
              <>
                <ErrorBox error={error} />
                <Button onClick={() => setAttempt(attempt + 1)}>
                  Retry connection
                </Button>
              </>
            ) : (
              <Loading />
            )}
          </main>
        )}
      </BrowserRouter>
    </QueryClientProvider>
  );
}

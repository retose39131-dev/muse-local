import { useCallback, useEffect, useState } from "react";
import type { SessionResponse } from "@muse/shared";
import { api } from "./lib/api";
import { translateError, useI18n } from "./lib/i18n";
import { AuthScreen } from "./components/auth-screen";
import { Shell } from "./components/shell";
import { BrandMark } from "./components/brand-mark";
import { Button } from "./components/ui/button";

type Phase =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "auth"; setupRequired: boolean }
  | { kind: "ready"; session: SessionResponse };

export function App() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });

  const refreshStatus = useCallback(async () => {
    setPhase({ kind: "loading" });
    try {
      const status = await api.authStatus();
      if (status.setupRequired) {
        setPhase({ kind: "auth", setupRequired: true });
        return;
      }
      if (!status.authenticated) {
        setPhase({ kind: "auth", setupRequired: false });
        return;
      }
      try {
        const session = await api.me();
        setPhase({ kind: "ready", session });
      } catch {
        setPhase({ kind: "auth", setupRequired: false });
      }
    } catch (error) {
      setPhase({
        kind: "error",
        message:
          error instanceof Error
            ? translateError(error.message)
            : t("Unable to reach Muse Local Control Plane."),
      });
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handleSignOut = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // The local UI returns to the login screen regardless; a stale cookie
      // will be rejected by the server on the next request.
    }
    setPhase({ kind: "auth", setupRequired: false });
  }, []);

  const handleSessionExpired = useCallback(() => {
    setPhase({ kind: "auth", setupRequired: false });
  }, []);

  if (phase.kind === "loading") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#f7f7f8] dark:bg-[#0b0b0c]">
        <div className="flex flex-col items-center gap-4 text-center">
          <BrandMark className="h-11 w-11 rounded-2xl" iconClassName="h-5 w-5" />
          <div className="flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-800 dark:border-zinc-700 dark:border-t-zinc-200" />
            {t("Connecting to Muse Local…")}
          </div>
        </div>
      </main>
    );
  }

  if (phase.kind === "error") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#f7f7f8] px-5 dark:bg-[#0b0b0c]">
        <div className="w-full max-w-md rounded-3xl border border-zinc-200/80 bg-white/90 p-7 text-center shadow-xl backdrop-blur dark:border-white/10 dark:bg-zinc-950/70">
          <BrandMark className="mx-auto mb-5 h-11 w-11 rounded-2xl" />
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950 dark:text-white">
            {t("Cannot reach Control Plane")}
          </h1>
          <p role="alert" className="mt-2 text-sm leading-6 text-zinc-500 dark:text-zinc-400">
            {phase.message}
          </p>
          <Button
            type="button"
            className="mt-6"
            onClick={() => void refreshStatus()}
          >
            {t("Try again")}
          </Button>
        </div>
      </main>
    );
  }

  if (phase.kind === "auth") {
    return (
      <AuthScreen
        key={phase.setupRequired ? "setup" : "login"}
        mode={phase.setupRequired ? "setup" : "login"}
        onSuccess={(session) => setPhase({ kind: "ready", session })}
        onAlreadySetup={() => void refreshStatus()}
      />
    );
  }

  return (
    <Shell
      session={phase.session}
      onSignOut={handleSignOut}
      onSessionExpired={handleSessionExpired}
    />
  );
}

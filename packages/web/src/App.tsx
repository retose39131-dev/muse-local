import { useAuthSession } from "./hooks/use-auth";
import { useI18n } from "./lib/i18n";
import { AuthScreen } from "./components/auth-screen";
import { Shell } from "./components/shell";
import { BrandMark } from "./components/brand-mark";
import { Button } from "./components/ui/button";
import { Spinner } from "./components/ui/spinner";
import { TooltipProvider } from "./components/ui/tooltip";

export function App() {
  return (
    <TooltipProvider>
      <AppContent />
    </TooltipProvider>
  );
}

function AppContent() {
  const { t } = useI18n();
  const auth = useAuthSession();

  if (auth.phase.kind === "loading") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-bg-primary">
        <div className="flex flex-col items-center gap-4 text-center">
          <BrandMark className="size-11 rounded-2xl" iconClassName="size-5" />
          <div className="flex items-center gap-2 text-sm text-text-secondary">
            <Spinner />
            {t("Connecting to Muse Local…")}
          </div>
        </div>
      </main>
    );
  }

  if (auth.phase.kind === "error") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-bg-primary px-5">
        <div className="w-full max-w-md rounded-3xl border border-fill-divider bg-fill-primary p-7 text-center shadow-xl backdrop-blur">
          <BrandMark className="mx-auto mb-5 size-11 rounded-2xl" />
          <h1 className="text-xl font-semibold tracking-tight text-text-primary">
            {t("Cannot reach Control Plane")}
          </h1>
          <p role="alert" className="mt-2 text-sm leading-6 text-text-secondary">
            {auth.phase.message}
          </p>
          <Button type="button" className="mt-6" onClick={() => void auth.refreshStatus()}>
            {t("Try again")}
          </Button>
        </div>
      </main>
    );
  }

  if (auth.phase.kind === "auth") {
    return (
      <AuthScreen
        key={auth.phase.setupRequired ? "setup" : "login"}
        mode={auth.phase.setupRequired ? "setup" : "login"}
        onSuccess={auth.completeAuth}
        onAlreadySetup={() => void auth.refreshStatus()}
      />
    );
  }

  return (
    <Shell
      session={auth.phase.session}
      onSignOut={auth.handleSignOut}
    />
  );
}

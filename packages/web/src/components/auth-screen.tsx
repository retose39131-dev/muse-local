import {
  ArrowRight,
  Eye,
  EyeOff,
  Fingerprint,
  HardDrive,
  Lock,
  ShieldCheck,
} from "lucide-react";
import type { SessionResponse } from "@muse/shared";
import { MIN_OWNER_PASSWORD_LENGTH } from "@muse/shared";
import { useAuthScreen } from "../hooks/use-auth";
import { passkeyOriginIssue } from "../lib/passkey";
import { useI18n } from "../lib/i18n";
import { cn } from "../lib/utils";
import { BrandMark } from "./brand-mark";
import { AlertBanner } from "./ui/alert-banner";
import { Button } from "./ui/button";
import { Field, FieldGroup, FieldLabel } from "./ui/form-field";
import { Input } from "./ui/input";
import { Separator } from "./ui/separator";
import { Spinner } from "./ui/spinner";

interface AuthScreenProps {
  mode: "setup" | "login";
  onSuccess: (session: SessionResponse) => void;
  onAlreadySetup?: () => void;
}

export function AuthScreen({
  mode,
  onSuccess,
  onAlreadySetup,
}: AuthScreenProps) {
  const { t } = useI18n();
  const auth = useAuthScreen({ mode, onSuccess, onAlreadySetup });
  const isSetup = mode === "setup";
  const passkeyIssue = passkeyOriginIssue();

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#f7f7f8] px-5 py-12 dark:bg-[var(--bg-primary)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 h-[520px] w-[720px] -translate-x-1/2 rounded-full bg-gradient-to-br from-violet-200/50 via-fuchsia-100/40 to-amber-100/40 blur-3xl dark:from-violet-700/15 dark:via-fuchsia-700/10 dark:to-amber-500/10" />
        <div className="absolute -bottom-48 -left-32 size-[420px] rounded-full bg-sky-100/40 blur-3xl dark:bg-sky-800/10" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(24,24,27,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(24,24,27,0.035)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_25%,transparent_72%)] dark:bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)]" />
      </div>

      <div className="animate-fade-up relative z-10 w-full max-w-[430px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <BrandMark className="mb-5 size-12 rounded-2xl" iconClassName="size-6" />
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500 dark:text-zinc-400">
            {t("Muse Local").toUpperCase()}
          </p>
          <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-zinc-950 dark:text-white">
            {isSetup ? t("Set up your private Muse") : t("Welcome back")}
          </h1>
          <p className="mt-2 max-w-[340px] text-sm leading-6 text-zinc-500 dark:text-zinc-400">
            {isSetup
              ? t("Create the single Owner passphrase for this self-hosted instance.")
              : t("Unlock your Owner workspace to continue with Muse.")}
          </p>
        </div>

        <div className="rounded-[26px] border border-zinc-200/80 bg-white/85 p-6 shadow-[0_24px_70px_-24px_rgba(24,24,27,0.28)] backdrop-blur-xl sm:p-7 dark:border-white/10 dark:bg-zinc-950/70 dark:shadow-[0_24px_70px_-24px_rgba(0,0,0,0.8)]">
          {!isSetup && auth.passkeyAvailable && !passkeyIssue ? (
            <div className="mb-5 flex flex-col gap-4">
              <Button
                type="button"
                size="lg"
                variant="outline"
                data-testid="passkey-login-button"
                disabled={auth.passkeyBusy || auth.submitting}
                onClick={() => void auth.handlePasskeyLogin()}
                className="w-full rounded-[14px] border-zinc-300/80 bg-white/80 shadow-sm dark:border-white/15 dark:bg-white/[0.05]"
              >
                {auth.passkeyBusy ? (
                  <Spinner />
                ) : (
                  <Fingerprint className="size-4.5 text-violet-600 dark:text-violet-300" />
                )}
                {auth.passkeyBusy
                  ? t("Waiting for Passkey…")
                  : t("Sign in with a Passkey")}
              </Button>
              <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400 dark:text-zinc-500">
                <Separator className="flex-1" />
                {t("or use passphrase")}
                <Separator className="flex-1" />
              </div>
            </div>
          ) : null}
          <form onSubmit={auth.handleSubmit} noValidate>
            <FieldGroup className="gap-5">
              <Field>
                <FieldLabel htmlFor="owner-passphrase">
                  {t("Owner passphrase")}
                </FieldLabel>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                  />
                  <Input
                    id="owner-passphrase"
                    name="password"
                    type={auth.showPassword ? "text" : "password"}
                    autoComplete={isSetup ? "new-password" : "current-password"}
                    autoFocus
                    required
                    minLength={isSetup ? MIN_OWNER_PASSWORD_LENGTH : 1}
                    maxLength={200}
                    value={auth.password}
                    disabled={auth.submitting}
                    onChange={(event) => auth.setPassword(event.target.value)}
                    placeholder={
                      isSetup
                        ? t("At least 8 characters")
                        : t("Your Owner passphrase")
                    }
                    aria-describedby={auth.error ? "auth-error" : undefined}
                    aria-invalid={Boolean(auth.error)}
                    className="pl-10 pr-11"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      auth.setShowPassword((current) => !current)
                    }
                    aria-label={
                      auth.showPassword
                        ? t("Hide passphrase")
                        : t("Show passphrase")
                    }
                    className="absolute right-1.5 top-1/2 inline-flex size-8 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/10 dark:hover:text-zinc-200"
                  >
                    {auth.showPassword ? (
                      <EyeOff className="size-4" />
                    ) : (
                      <Eye className="size-4" />
                    )}
                  </button>
                </div>
              </Field>

              {isSetup ? (
                <Field>
                  <FieldLabel htmlFor="owner-passphrase-confirm">
                    {t("Confirm passphrase")}
                  </FieldLabel>
                  <div className="relative">
                    <ShieldCheck
                      aria-hidden="true"
                      className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                    />
                    <Input
                      id="owner-passphrase-confirm"
                      name="passwordConfirmation"
                      type={auth.showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      minLength={MIN_OWNER_PASSWORD_LENGTH}
                      maxLength={200}
                      value={auth.confirmPassword}
                      disabled={auth.submitting}
                      onChange={(event) =>
                        auth.setConfirmPassword(event.target.value)
                      }
                      placeholder={t("Repeat your passphrase")}
                      className="pl-10"
                    />
                  </div>
                </Field>
              ) : null}

              {auth.error ? (
                <AlertBanner id="auth-error" tone="error">
                  {auth.error}
                </AlertBanner>
              ) : null}

              <Button
                type="submit"
                size="lg"
                disabled={auth.submitting || auth.passkeyBusy}
                className="w-full rounded-[14px]"
              >
                {auth.submitting ? <Spinner /> : null}
                {isSetup ? t("Create Owner & Enter") : t("Unlock Muse")}
                {!auth.submitting ? (
                  <ArrowRight className="size-4" data-icon="inline-end" />
                ) : null}
              </Button>
            </FieldGroup>
          </form>

          <ul className="mt-6 flex flex-col gap-3 border-t border-zinc-100 pt-5 text-[12.5px] leading-5 text-zinc-500 dark:border-white/10 dark:text-zinc-400">
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {t("Single Owner access.")}
                </span>{" "}
                {t("Only you can unlock this instance.")}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-violet-600 dark:text-violet-400" />
              <span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {t("Vault encrypted at rest.")}
                </span>{" "}
                {t("AES-256-GCM keys never enter the Sandbox.")}
              </span>
            </li>
            {!isSetup && auth.passkeyAvailable && !passkeyIssue ? (
              <li className="flex items-start gap-2.5">
                <Fingerprint className="mt-0.5 size-4 shrink-0 text-violet-600 dark:text-violet-400" />
                <span>
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    {t("Passkey ready.")}
                  </span>{" "}
                  {t(
                    "Passwordless sign-in is enabled; the passphrase still works as a fallback.",
                  )}
                </span>
              </li>
            ) : null}
            <li className="flex items-start gap-2.5">
              <HardDrive className="mt-0.5 size-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
              <span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {t("Local-first control.")}
                </span>{" "}
                {t("Your memory and files stay on your own host.")}
              </span>
            </li>
          </ul>
        </div>

        <p
          className={cn(
            "mt-5 text-center text-xs text-zinc-400 dark:text-zinc-600",
          )}
        >
          {t("Muse Local · Private self-hosted agent runtime")}
        </p>
      </div>
    </main>
  );
}

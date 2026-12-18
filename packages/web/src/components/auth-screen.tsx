import { useEffect, useState, type FormEvent } from "react";
import {
  startAuthentication,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  Fingerprint,
  HardDrive,
  Lock,
  ShieldCheck,
} from "lucide-react";
import type { PasskeyLoginVerifyRequest, SessionResponse } from "@muse/shared";
import { MIN_OWNER_PASSWORD_LENGTH } from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { passkeyOriginIssue } from "../lib/passkey";
import { translateError, useI18n } from "../lib/i18n";
import { cn } from "../lib/utils";
import { BrandMark } from "./brand-mark";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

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
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  const passkeyIssue = passkeyOriginIssue();
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetup = mode === "setup";

  useEffect(() => {
    if (isSetup) return;
    let cancelled = false;
    api
      .passkeyAvailability()
      .then((result) => {
        if (!cancelled) setPasskeyAvailable(result.available);
      })
      .catch(() => {
        if (!cancelled) setPasskeyAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isSetup]);

  const handlePasskeyLogin = async () => {
    if (passkeyBusy || submitting) return;
    setError(null);
    setPasskeyBusy(true);
    try {
      const started = await api.passkeyLoginOptions();
      const response = await startAuthentication({
        optionsJSON: started.options as unknown as PublicKeyCredentialRequestOptionsJSON,
      });
      const session = await api.loginWithPasskey({
        flowId: started.flowId,
        response: response as unknown as PasskeyLoginVerifyRequest["response"],
      });
      onSuccess(session);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "SecurityError") {
        setError(
          t("Passkey login needs a domain name such as localhost or an HTTPS hostname; browsers reject IP-address origins."),
        );
      } else if (caught instanceof ApiError) {
        if (caught.code === "NO_PASSKEYS") {
          setPasskeyAvailable(false);
          setError(t("No Passkey is registered yet. Unlock with your passphrase and add one in Settings."));
        } else if (caught.code === "SETUP_REQUIRED" && onAlreadySetup) {
          onAlreadySetup();
        } else {
          setError(caught.message);
        }
      } else if (
        caught instanceof DOMException &&
        (caught.name === "NotAllowedError" || caught.name === "AbortError")
      ) {
        setError(t("Passkey prompt was cancelled or timed out. You can still use your passphrase."));
      } else {
        setError(t("Passkey login could not be completed in this browser."));
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    if (isSetup) {
      if (password.length < MIN_OWNER_PASSWORD_LENGTH) {
        setError(
          t("Passphrase must be at least {min} characters.", {
            min: MIN_OWNER_PASSWORD_LENGTH,
          }),
        );
        return;
      }
      if (password !== confirmPassword) {
        setError(t("Passphrases do not match."));
        return;
      }
    }

    setSubmitting(true);
    try {
      const session = isSetup
        ? await api.setup(password)
        : await api.login(password);
      onSuccess(session);
    } catch (caught) {
      if (caught instanceof ApiError) {
        if (caught.code === "ALREADY_SETUP" && onAlreadySetup) {
          onAlreadySetup();
          return;
        }
        setError(
          caught.code === "INVALID_CREDENTIALS"
            ? t("Incorrect passphrase. Please try again.")
            : translateError(caught.message),
        );
      } else {
        setError(t("Something went wrong. Please try again."));
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#f7f7f8] px-5 py-12 dark:bg-[#0b0b0c]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -top-40 left-1/2 h-[520px] w-[720px] -translate-x-1/2 rounded-full bg-gradient-to-br from-violet-200/50 via-fuchsia-100/40 to-amber-100/40 blur-3xl dark:from-violet-700/15 dark:via-fuchsia-700/10 dark:to-amber-500/10" />
        <div className="absolute -bottom-48 -left-32 h-[420px] w-[420px] rounded-full bg-sky-100/40 blur-3xl dark:bg-sky-800/10" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgba(24,24,27,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(24,24,27,0.035)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_25%,transparent_72%)] dark:bg-[linear-gradient(to_right,rgba(255,255,255,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.04)_1px,transparent_1px)]" />
      </div>

      <div className="animate-fade-up relative z-10 w-full max-w-[430px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <BrandMark className="mb-5 h-12 w-12 rounded-2xl" iconClassName="h-6 w-6" />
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
          {!isSetup && passkeyAvailable && !passkeyIssue ? (
            <div className="mb-5 space-y-4">
              <Button
                type="button"
                size="lg"
                variant="outline"
                data-testid="passkey-login-button"
                disabled={passkeyBusy || submitting}
                onClick={() => void handlePasskeyLogin()}
                className="w-full rounded-[14px] border-zinc-300/80 bg-white/80 shadow-sm dark:border-white/15 dark:bg-white/[0.05]"
              >
                {passkeyBusy ? (
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                ) : (
                  <Fingerprint className="h-4.5 w-4.5 text-violet-600 dark:text-violet-300" />
                )}
                {passkeyBusy ? t("Waiting for Passkey…") : t("Sign in with a Passkey")}
              </Button>
              <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400 dark:text-zinc-500">
                <span className="h-px flex-1 bg-zinc-200 dark:bg-white/10" />
                {t("or use passphrase")}
                <span className="h-px flex-1 bg-zinc-200 dark:bg-white/10" />
              </div>
            </div>
          ) : null}
          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            <div className="space-y-2">
              <label
                htmlFor="owner-passphrase"
                className="block text-[13px] font-medium text-zinc-800 dark:text-zinc-200"
              >
                {t("Owner passphrase")}
              </label>
              <div className="relative">
                <Lock
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                />
                <Input
                  id="owner-passphrase"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={isSetup ? "new-password" : "current-password"}
                  autoFocus
                  required
                  minLength={isSetup ? MIN_OWNER_PASSWORD_LENGTH : 1}
                  maxLength={200}
                  value={password}
                  disabled={submitting}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={isSetup ? t("At least 8 characters") : t("Your Owner passphrase")}
                  aria-describedby={error ? "auth-error" : undefined}
                  aria-invalid={Boolean(error)}
                  className="pl-10 pr-11"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((current) => !current)}
                  aria-label={showPassword ? t("Hide passphrase") : t("Show passphrase")}
                  className="absolute right-1.5 top-1/2 inline-flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-white/10 dark:hover:text-zinc-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {isSetup ? (
              <div className="space-y-2">
                <label
                  htmlFor="owner-passphrase-confirm"
                  className="block text-[13px] font-medium text-zinc-800 dark:text-zinc-200"
                >
                  {t("Confirm passphrase")}
                </label>
                <div className="relative">
                  <ShieldCheck
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400 dark:text-zinc-500"
                  />
                  <Input
                    id="owner-passphrase-confirm"
                    name="passwordConfirmation"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={MIN_OWNER_PASSWORD_LENGTH}
                    maxLength={200}
                    value={confirmPassword}
                    disabled={submitting}
                    onChange={(event) => setConfirmPassword(event.target.value)}
                    placeholder={t("Repeat your passphrase")}
                    className="pl-10"
                  />
                </div>
              </div>
            ) : null}

            {error ? (
              <div
                id="auth-error"
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] leading-5 text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <Button
              type="submit"
              size="lg"
              disabled={submitting || passkeyBusy}
              className="w-full rounded-[14px]"
            >
              {submitting ? (
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
              ) : null}
              {isSetup ? t("Create Owner & Enter") : t("Unlock Muse")}
              {!submitting ? <ArrowRight className="h-4 w-4" /> : null}
            </Button>
          </form>

          <ul className="mt-6 space-y-3 border-t border-zinc-100 pt-5 text-[12.5px] leading-5 text-zinc-500 dark:border-white/10 dark:text-zinc-400">
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              <span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {t("Single Owner access.")}
                </span>{" "}
                {t("Only you can unlock this instance.")}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
              <span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {t("Vault encrypted at rest.")}
                </span>{" "}
                {t("AES-256-GCM keys never enter the Sandbox.")}
              </span>
            </li>
            {!isSetup && passkeyAvailable && !passkeyIssue ? (
              <li className="flex items-start gap-2.5">
                <Fingerprint className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-400" />
                <span>
                  <span className="font-medium text-zinc-700 dark:text-zinc-300">
                    {t("Passkey ready.")}
                  </span>{" "}
                  {t("Passwordless sign-in is enabled; the passphrase still works as a fallback.")}
                </span>
              </li>
            ) : null}
            <li className="flex items-start gap-2.5">
              <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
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

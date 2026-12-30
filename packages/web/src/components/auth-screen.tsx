import { ArrowRight, Eye, EyeOff, Fingerprint, HardDrive, Lock, ShieldCheck } from "lucide-react";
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
import { IconButton } from "./ui/icon-button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./ui/input-group";
import { Separator } from "./ui/separator";
import { Spinner } from "./ui/spinner";

interface AuthScreenProps {
  mode: "setup" | "login";
  onSuccess: (session: SessionResponse) => void;
  onAlreadySetup?: () => void;
}

export function AuthScreen({ mode, onSuccess, onAlreadySetup }: AuthScreenProps) {
  const { t } = useI18n();
  const auth = useAuthScreen({ mode, onSuccess, onAlreadySetup });
  const isSetup = mode === "setup";
  const passkeyIssue = passkeyOriginIssue();

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-bg-primary px-5 py-12">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 h-[520px] w-[720px] -translate-x-1/2 rounded-full bg-accent-soft blur-3xl" />
        <div className="absolute -bottom-48 -left-32 size-[420px] rounded-full bg-accent-soft blur-3xl" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,color-mix(in_srgb,var(--fill-divider)_45%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_srgb,var(--fill-divider)_45%,transparent)_1px,transparent_1px)] bg-[size:44px_44px] [mask-image:radial-gradient(ellipse_at_center,black_25%,transparent_72%)]" />
      </div>

      <div className="animate-fade-up relative z-10 w-full max-w-[430px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <BrandMark className="mb-5 size-12 rounded-2xl" iconClassName="size-6" />
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.22em] text-text-secondary">
            {t("Muse Local").toUpperCase()}
          </p>
          <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-text-primary">
            {isSetup ? t("Set up your private Muse") : t("Welcome back")}
          </h1>
          <p className="mt-2 max-w-[340px] text-sm leading-6 text-text-secondary">
            {isSetup
              ? t("Create the single Owner passphrase for this self-hosted instance.")
              : t("Unlock your Owner workspace to continue with Muse.")}
          </p>
        </div>

        <div className="rounded-[26px] border border-fill-divider bg-fill-primary p-6 shadow-elevation-3 backdrop-blur-xl sm:p-7">
          {!isSetup && auth.passkeyAvailable && !passkeyIssue ? (
            <div className="mb-5 flex flex-col gap-4">
              <Button
                type="button"
                size="lg"
                variant="outline"
                data-testid="passkey-login-button"
                aria-busy={auth.passkeyBusy}
                disabled={auth.passkeyBusy || auth.submitting}
                onClick={() => void auth.handlePasskeyLogin()}
                className="w-full rounded-[14px] border-fill-divider bg-fill-primary shadow-sm"
              >
                {auth.passkeyBusy ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <Fingerprint data-icon="inline-start" className="text-accent" />
                )}
                {auth.passkeyBusy ? t("Waiting for Passkey…") : t("Sign in with a Passkey")}
              </Button>
              <div className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-[0.14em] text-text-tertiary">
                <Separator className="flex-1" />
                {t("or use passphrase")}
                <Separator className="flex-1" />
              </div>
            </div>
          ) : null}
          <form onSubmit={auth.handleSubmit} noValidate>
            <FieldGroup className="gap-5">
              <Field invalid={Boolean(auth.error)}>
                <FieldLabel htmlFor="owner-passphrase">{t("Owner passphrase")}</FieldLabel>
                <InputGroup className="h-11">
                  <InputGroupAddon align="start">
                    <Lock aria-hidden="true" className="size-4 text-text-tertiary" />
                  </InputGroupAddon>
                  <InputGroupInput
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
                    placeholder={isSetup ? t("At least 8 characters") : t("Your Owner passphrase")}
                    aria-describedby={auth.error ? "auth-error" : undefined}
                    aria-invalid={Boolean(auth.error)}
                    inputSize="lg"
                    className="h-11"
                  />
                  <InputGroupAddon align="end">
                    <IconButton
                      icon={auth.showPassword ? EyeOff : Eye}
                      label={auth.showPassword ? t("Hide passphrase") : t("Show passphrase")}
                      size={32}
                      variant="plain"
                      onClick={() => auth.setShowPassword((current) => !current)}
                      className="rounded-lg text-text-tertiary hover:text-text-secondary"
                    />
                  </InputGroupAddon>
                </InputGroup>
              </Field>

              {isSetup ? (
                <Field invalid={Boolean(auth.error)}>
                  <FieldLabel htmlFor="owner-passphrase-confirm">
                    {t("Confirm passphrase")}
                  </FieldLabel>
                  <InputGroup className="h-11">
                    <InputGroupAddon align="start">
                      <ShieldCheck aria-hidden="true" className="size-4 text-text-tertiary" />
                    </InputGroupAddon>
                    <InputGroupInput
                      id="owner-passphrase-confirm"
                      name="passwordConfirmation"
                      type={auth.showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      required
                      minLength={MIN_OWNER_PASSWORD_LENGTH}
                      maxLength={200}
                      value={auth.confirmPassword}
                      disabled={auth.submitting}
                      onChange={(event) => auth.setConfirmPassword(event.target.value)}
                      placeholder={t("Repeat your passphrase")}
                      aria-invalid={Boolean(auth.error)}
                      inputSize="lg"
                      className="h-11"
                    />
                  </InputGroup>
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
                aria-busy={auth.submitting}
                disabled={auth.submitting || auth.passkeyBusy}
                className="w-full rounded-[14px]"
              >
                {auth.submitting ? <Spinner data-icon="inline-start" /> : null}
                {isSetup ? t("Create Owner & Enter") : t("Unlock Muse")}
                {!auth.submitting ? <ArrowRight data-icon="inline-end" /> : null}
              </Button>
            </FieldGroup>
          </form>

          <Separator className="mt-6" />

          <ul className="mt-5 flex flex-col gap-3 text-[12.5px] leading-5 text-text-secondary">
            <li className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-text-success" />
              <span>
                <span className="font-medium text-text-secondary">{t("Single Owner access.")}</span>{" "}
                {t("Only you can unlock this instance.")}
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <Lock className="mt-0.5 size-4 shrink-0 text-accent" />
              <span>
                <span className="font-medium text-text-secondary">
                  {t("Vault encrypted at rest.")}
                </span>{" "}
                {t("AES-256-GCM keys never enter the Sandbox.")}
              </span>
            </li>
            {!isSetup && auth.passkeyAvailable && !passkeyIssue ? (
              <li className="flex items-start gap-2.5">
                <Fingerprint className="mt-0.5 size-4 shrink-0 text-accent" />
                <span>
                  <span className="font-medium text-text-secondary">{t("Passkey ready.")}</span>{" "}
                  {t("Passwordless sign-in is enabled; the passphrase still works as a fallback.")}
                </span>
              </li>
            ) : null}
            <li className="flex items-start gap-2.5">
              <HardDrive className="mt-0.5 size-4 shrink-0 text-text-secondary" />
              <span>
                <span className="font-medium text-text-secondary">{t("Local-first control.")}</span>{" "}
                {t("Your memory and files stay on your own host.")}
              </span>
            </li>
          </ul>
        </div>

        <p className={cn("mt-5 text-center text-xs text-text-tertiary")}>
          {t("Muse Local · Private self-hosted agent runtime")}
        </p>
      </div>
    </main>
  );
}

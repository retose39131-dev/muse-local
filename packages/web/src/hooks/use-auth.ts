import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { startAuthentication } from "@simplewebauthn/browser";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/browser";
import type {
  PasskeyLoginVerifyRequest,
  SessionResponse,
} from "@muse/shared";
import { MIN_OWNER_PASSWORD_LENGTH } from "@muse/shared";
import { ApiError, api } from "../lib/api";
import { translateError, useI18n } from "../lib/i18n";

export type AuthPhase =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "auth"; setupRequired: boolean }
  | { kind: "ready"; session: SessionResponse };

export function useAuthSession() {
  const [phase, setPhase] = useState<AuthPhase>({ kind: "loading" });
  const mountedRef = useRef(true);
  const statusSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      statusSeqRef.current += 1;
    };
  }, []);

  const refreshStatus = useCallback(async () => {
    const seq = ++statusSeqRef.current;
    setPhase({ kind: "loading" });
    try {
      const status = await api.authStatus();
      if (!mountedRef.current || seq !== statusSeqRef.current) return;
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
        if (!mountedRef.current || seq !== statusSeqRef.current) return;
        setPhase({ kind: "ready", session });
      } catch {
        if (!mountedRef.current || seq !== statusSeqRef.current) return;
        setPhase({ kind: "auth", setupRequired: false });
      }
    } catch (error) {
      if (!mountedRef.current || seq !== statusSeqRef.current) return;
      setPhase({
        kind: "error",
        message:
          error instanceof Error
            ? translateError(error.message)
            : translateError("Unable to reach Muse Local Control Plane."),
      });
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const handleSignOut = useCallback(async () => {
    statusSeqRef.current += 1;
    try {
      await api.logout();
    } catch {
      // The local UI returns to the login screen regardless; a stale cookie
      // will be rejected by the server on the next request.
    }
    if (mountedRef.current) setPhase({ kind: "auth", setupRequired: false });
  }, []);

  const handleSessionExpired = useCallback(() => {
    statusSeqRef.current += 1;
    setPhase({ kind: "auth", setupRequired: false });
  }, []);

  const completeAuth = useCallback((session: SessionResponse) => {
    statusSeqRef.current += 1;
    setPhase({ kind: "ready", session });
  }, []);

  return {
    phase,
    refreshStatus,
    handleSignOut,
    handleSessionExpired,
    completeAuth,
  };
}

export interface AuthScreenOptions {
  mode: "setup" | "login";
  onSuccess: (session: SessionResponse) => void;
  onAlreadySetup?: () => void;
}

export function useAuthScreen({
  mode,
  onSuccess,
  onAlreadySetup,
}: AuthScreenOptions) {
  const { t } = useI18n();
  const isSetup = mode === "setup";
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const handlePasskeyLogin = useCallback(async () => {
    if (passkeyBusy || submitting) return;
    setError(null);
    setPasskeyBusy(true);
    try {
      const started = await api.passkeyLoginOptions();
      const response = await startAuthentication({
        optionsJSON:
          started.options as unknown as PublicKeyCredentialRequestOptionsJSON,
      });
      const session = await api.loginWithPasskey({
        flowId: started.flowId,
        response: response as unknown as PasskeyLoginVerifyRequest["response"],
      });
      onSuccess(session);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "SecurityError") {
        setError(
          t(
            "Passkey login needs a domain name such as localhost or an HTTPS hostname; browsers reject IP-address origins.",
          ),
        );
      } else if (caught instanceof ApiError) {
        if (caught.code === "NO_PASSKEYS") {
          setPasskeyAvailable(false);
          setError(
            t(
              "No Passkey is registered yet. Unlock with your passphrase and add one in Settings.",
            ),
          );
        } else if (caught.code === "SETUP_REQUIRED" && onAlreadySetup) {
          onAlreadySetup();
        } else {
          setError(translateError(caught.message));
        }
      } else if (
        caught instanceof DOMException &&
        (caught.name === "NotAllowedError" || caught.name === "AbortError")
      ) {
        setError(
          t(
            "Passkey prompt was cancelled or timed out. You can still use your passphrase.",
          ),
        );
      } else {
        setError(t("Passkey login could not be completed in this browser."));
      }
    } finally {
      setPasskeyBusy(false);
    }
  }, [onAlreadySetup, onSuccess, passkeyBusy, submitting, t]);

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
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
    },
    [confirmPassword, isSetup, onAlreadySetup, onSuccess, password, submitting, t],
  );

  return {
    password,
    setPassword,
    confirmPassword,
    setConfirmPassword,
    showPassword,
    setShowPassword,
    submitting,
    passkeyAvailable,
    passkeyBusy,
    error,
    handlePasskeyLogin,
    handleSubmit,
  };
}

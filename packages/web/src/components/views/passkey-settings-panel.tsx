import { Fingerprint, KeyRound, ShieldCheck } from "lucide-react";
import { usePasskeys } from "../../hooks/use-passkeys";
import { PasskeyRow } from "../settings/passkey-row";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { Skeleton } from "../ui/skeleton";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Spinner } from "../ui/spinner";

export function PasskeySettingsPanel() {
  const { t } = useI18n();
  const {
    passkeys,
    loading,
    nameDraft,
    setNameDraft,
    registering,
    deletingId,
    editingId,
    setEditingId,
    renameDraft,
    setRenameDraft,
    renaming,
    notice,
    originIssue,
    supported,
    handleRegister,
    startRename,
    commitRename,
    handleDelete,
  } = usePasskeys();

  return (
    <section
      aria-labelledby="passkey-settings-heading"
      data-testid="passkey-settings-panel"
      className="mt-10"
    >
      <div className="flex items-center gap-2">
        <Fingerprint className="size-4 text-text-tertiary" aria-hidden="true" />
        <h2
          id="passkey-settings-heading"
          className="text-[13px] font-semibold uppercase tracking-[0.14em] text-text-secondary"
        >
          {t("Security & access")}
        </h2>
      </div>

      <Card variant="glass" className="mt-3 p-4">
        <div className="flex flex-wrap items-start gap-3">
          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
            <KeyRound className="size-4.5" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[13.5px] font-semibold text-text-primary">
              {t("Passkeys (WebAuthn)")}
            </h3>
            <p className="mt-1 max-w-2xl text-[11.5px] leading-5 text-text-secondary">
              {t(
                "Register a platform or hardware Passkey for passwordless sign-in. Private keys stay inside your authenticator and never reach the Control Plane. Your Owner passphrase always remains available as a fallback.",
              )}
            </p>
          </div>
          <Badge
            tone="outline"
            size="md"
            data-testid="passkey-count"
            className="bg-fill-primary"
          >
            <ShieldCheck className="text-text-success" aria-hidden="true" />
            {t("{count} registered", { count: passkeys.length })}
          </Badge>
        </div>

        {!supported ? (
          <AlertBanner
            tone="warning"
            testId="passkey-https-note"
            className="mt-3"
          >
            {originIssue
              ? t(originIssue)
              : t(
                  "This browser does not expose WebAuthn. Use a modern browser over HTTPS or localhost.",
                )}
          </AlertBanner>
        ) : null}

        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <label htmlFor="passkey-name" className="sr-only">
            {t("Passkey name")}
          </label>
          <Input
            id="passkey-name"
            data-testid="passkey-name-input"
            value={nameDraft}
            disabled={registering}
            maxLength={60}
            onChange={(event) => setNameDraft(event.target.value)}
            placeholder={t("Passkey name (e.g. MacBook Touch ID)")}
            className="h-10 rounded-xl sm:max-w-xs"
          />
          <Button
            type="button"
            size="sm"
            data-testid="passkey-register-submit"
            aria-busy={registering}
            disabled={registering || !supported}
            onClick={() => void handleRegister()}
            className="h-10 rounded-xl px-3.5"
          >
            {registering ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Fingerprint data-icon="inline-start" />
            )}
            {t(registering ? "Waiting for authenticator…" : "Register Passkey")}
          </Button>
        </div>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="passkey-notice" className="mt-3">
            <span>{notice.text}</span>
          </AlertBanner>
        ) : null}

        <div className="mt-4 flex flex-col gap-2">
          {loading ? (
            <Skeleton className="h-4 w-32" />
          ) : passkeys.length === 0 ? (
            <EmptyState
              testId="passkey-empty"
              description={t(
                "No Passkeys registered yet. Add one above to unlock Muse with your device biometrics.",
              )}
            />
          ) : (
            passkeys.map((passkey) => (
              <PasskeyRow
                key={passkey.id}
                passkey={passkey}
                editing={editingId === passkey.id}
                deleting={deletingId === passkey.id}
                renaming={renaming}
                renameDraft={renameDraft}
                onRenameDraftChange={setRenameDraft}
                onStartRename={startRename}
                onCommitRename={commitRename}
                onCancelRename={() => setEditingId(null)}
                onDelete={handleDelete}
              />
            ))
          )}
        </div>
      </Card>
    </section>
  );
}

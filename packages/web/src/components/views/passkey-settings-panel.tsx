import { Fragment } from "react";
import { Fingerprint, KeyRound, ShieldCheck } from "lucide-react";
import { usePasskeys } from "../../hooks/use-passkeys";
import { useI18n } from "../../lib/i18n";
import { PasskeyRow } from "../settings/passkey-row";
import { AlertBanner } from "../ui/alert-banner";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { FieldLabel } from "../ui/form-field";
import { Input } from "../ui/input";
import { Separator } from "../ui/separator";
import { Skeleton } from "../ui/skeleton";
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
      className="flex flex-col gap-1.5"
    >
      <h2
        id="passkey-settings-heading"
        className="text-subheadline-emphasized text-text-secondary"
      >
        {t("Security & access")}
      </h2>

      <Card variant="glass" className="flex flex-col gap-3 p-3.5">
        <div className="flex flex-wrap items-start gap-3">
          <KeyRound
            className="mt-0.5 size-5 shrink-0 text-text-primary"
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <h3 className="text-body-medium-muse text-text-primary">
              {t("Passkeys (WebAuthn)")}
            </h3>
            <p className="mt-0.5 text-footnote text-text-secondary">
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
          <AlertBanner tone="warning" testId="passkey-https-note">
            {originIssue
              ? t(originIssue)
              : t(
                  "This browser does not expose WebAuthn. Use a modern browser over HTTPS or localhost.",
                )}
          </AlertBanner>
        ) : null}

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <FieldLabel htmlFor="passkey-name" className="sr-only">
            {t("Passkey name")}
          </FieldLabel>
          <Input
            id="passkey-name"
            data-testid="passkey-name-input"
            value={nameDraft}
            disabled={registering}
            maxLength={60}
            onChange={(event) => setNameDraft(event.target.value)}
            placeholder={t("Passkey name (e.g. MacBook Touch ID)")}
            className="sm:max-w-xs"
          />
          <Button
            type="button"
            size="sm"
            data-testid="passkey-register-submit"
            aria-busy={registering}
            disabled={registering || !supported}
            onClick={() => void handleRegister()}
          >
            {registering ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Fingerprint data-icon="inline-start" aria-hidden="true" />
            )}
            {t(registering ? "Waiting for authenticator…" : "Register Passkey")}
          </Button>
        </div>

        {notice ? (
          <AlertBanner tone={notice.kind} testId="passkey-notice">
            <span>{notice.text}</span>
          </AlertBanner>
        ) : null}

        {loading ? (
          <Skeleton className="h-4 w-32" />
        ) : passkeys.length === 0 ? (
          <EmptyState
            testId="passkey-empty"
            className="py-5"
            description={t(
              "No Passkeys registered yet. Add one above to unlock Muse with your device biometrics.",
            )}
          />
        ) : (
          <div className="flex flex-col rounded-12 bg-fill-secondary-elevated p-1">
            {passkeys.map((passkey, index) => (
              <Fragment key={passkey.id}>
                {index > 0 ? <Separator className="mx-3 w-auto" /> : null}
                <PasskeyRow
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
              </Fragment>
            ))}
          </div>
        )}
      </Card>
    </section>
  );
}

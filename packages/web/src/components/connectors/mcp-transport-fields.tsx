import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Checkbox } from "../ui/checkbox";
import { Field, FieldGroup, FieldLabel, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import type { McpServerFormModel } from "./mcp-server-form";

export interface McpTransportFieldsProps {
  editingId: string | null;
  busy: string | null;
  form: McpServerFormModel;
}

/** Pure presentational transport inputs and saved Vault secret clear controls. */
export function McpTransportFields({
  editingId,
  busy,
  form,
}: McpTransportFieldsProps) {
  const { t } = useI18n();
  const {
    transport,
    url,
    onUrlChange,
    headersText,
    onHeadersTextChange,
    command,
    onCommandChange,
    argsText,
    onArgsTextChange,
    envText,
    onEnvTextChange,
    editingHeaderNames,
    editingEnvNames,
    clearHeaders,
    onClearHeadersChange,
    clearEnv,
    onClearEnvChange,
  } = form;
  const clearHeadersDisabled = headersText.trim().length > 0 || busy !== null;
  const clearEnvDisabled = envText.trim().length > 0 || busy !== null;

  return (
    <>
      <FieldGroup columns={2} className="mt-3">
        {transport === "stdio" ? (
          <>
            <FormField label={t("Command")} htmlFor="mcp-command-input">
              <Input
                id="mcp-command-input"
                data-testid="mcp-command-input"
                aria-label={t("MCP stdio command")}
                value={command}
                onChange={(event) => onCommandChange(event.target.value)}
                placeholder="node"
                className="font-mono text-footnote"
              />
            </FormField>
            <FormField
              label={t("Arguments (one per line or JSON array)")}
              htmlFor="mcp-args-input"
            >
              <Textarea
                id="mcp-args-input"
                data-testid="mcp-args-input"
                aria-label={t("MCP stdio arguments")}
                value={argsText}
                onChange={(event) => onArgsTextChange(event.target.value)}
                rows={2}
                placeholder="/path/to/mcp-server.mjs"
                className="muse-scrollbar w-full font-mono text-footnote"
              />
            </FormField>
            <FormField
              label={t(
                "Environment secrets (KEY=VALUE per line, encrypted in Vault)",
              )}
              htmlFor="mcp-env-input"
              className="sm:col-span-2"
            >
              <Textarea
                id="mcp-env-input"
                data-testid="mcp-env-input"
                aria-label={t("MCP stdio environment")}
                value={envText}
                onChange={(event) => onEnvTextChange(event.target.value)}
                rows={2}
                placeholder="MCP_API_TOKEN=secret-value"
                className="muse-scrollbar w-full font-mono text-footnote"
              />
            </FormField>
          </>
        ) : (
          <>
            <FormField label={t("Endpoint URL")} htmlFor="mcp-url-input">
              <Input
                id="mcp-url-input"
                data-testid="mcp-url-input"
                aria-label={t("MCP server URL")}
                value={url}
                onChange={(event) => onUrlChange(event.target.value)}
                placeholder="https://mcp.example.com/mcp"
                className="font-mono text-footnote"
              />
            </FormField>
            <FormField
              label={t(
                "Auth headers (Name: Value per line, encrypted in Vault)",
              )}
              htmlFor="mcp-headers-input"
            >
              <Textarea
                id="mcp-headers-input"
                data-testid="mcp-headers-input"
                aria-label={t("MCP auth headers")}
                value={headersText}
                onChange={(event) => onHeadersTextChange(event.target.value)}
                rows={2}
                placeholder="Authorization: Bearer secret-token"
                className="muse-scrollbar w-full font-mono text-footnote"
              />
            </FormField>
          </>
        )}
      </FieldGroup>
      {editingId && transport !== "stdio" && editingHeaderNames.length > 0 ? (
        <div className="mt-3 flex flex-col gap-1.5">
          <p className="text-caption-1 text-text-secondary">
            {t("Saved Vault headers: {headers} — leave blank to keep them.", {
              headers: editingHeaderNames.join(", "),
            })}
          </p>
          <Field
            orientation="horizontal"
            disabled={clearHeadersDisabled}
            className="gap-1.5"
          >
            <Checkbox
              id="mcp-clear-headers"
              testId="mcp-clear-headers"
              checked={clearHeaders}
              disabled={clearHeadersDisabled}
              onCheckedChange={onClearHeadersChange}
              ariaLabel={t("Clear saved auth headers")}
            />
            <FieldLabel
              htmlFor="mcp-clear-headers"
              className={cn(
                "text-caption-1 font-normal text-text-secondary",
                clearHeadersDisabled
                  ? "cursor-not-allowed opacity-60"
                  : "cursor-pointer",
              )}
            >
              {t("Clear saved auth headers")}
            </FieldLabel>
          </Field>
        </div>
      ) : null}
      {editingId && transport === "stdio" && editingEnvNames.length > 0 ? (
        <div className="mt-3 flex flex-col gap-1.5">
          <p className="text-caption-1 text-text-secondary">
            {t(
              "Saved Vault environment secrets: {names} — leave blank to keep them.",
              {
                names: editingEnvNames.join(", "),
              },
            )}
          </p>
          <Field
            orientation="horizontal"
            disabled={clearEnvDisabled}
            className="gap-1.5"
          >
            <Checkbox
              id="mcp-clear-env"
              testId="mcp-clear-env"
              checked={clearEnv}
              disabled={clearEnvDisabled}
              onCheckedChange={onClearEnvChange}
              ariaLabel={t("Clear saved environment secrets")}
            />
            <FieldLabel
              htmlFor="mcp-clear-env"
              className={cn(
                "text-caption-1 font-normal text-text-secondary",
                clearEnvDisabled
                  ? "cursor-not-allowed opacity-60"
                  : "cursor-pointer",
              )}
            >
              {t("Clear saved environment secrets")}
            </FieldLabel>
          </Field>
        </div>
      ) : null}
    </>
  );
}

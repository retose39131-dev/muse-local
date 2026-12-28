import type { FormEvent } from "react";
import { Plus } from "lucide-react";
import type { McpTransportKind } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Checkbox } from "../ui/checkbox";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FormField,
} from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";
import { Textarea } from "../ui/textarea";

export interface McpServerFormModel {
  name: string;
  onNameChange: (value: string) => void;
  transport: McpTransportKind;
  onTransportChange: (value: McpTransportKind) => void;
  url: string;
  onUrlChange: (value: string) => void;
  headersText: string;
  onHeadersTextChange: (value: string) => void;
  command: string;
  onCommandChange: (value: string) => void;
  argsText: string;
  onArgsTextChange: (value: string) => void;
  envText: string;
  onEnvTextChange: (value: string) => void;
  editingHeaderNames: string[];
  editingEnvNames: string[];
  clearHeaders: boolean;
  onClearHeadersChange: (value: boolean) => void;
  clearEnv: boolean;
  onClearEnvChange: (value: boolean) => void;
}

export interface McpServerFormProps {
  editingId: string | null;
  busy: string | null;
  form: McpServerFormModel;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancelEdit: () => void;
}

export function McpServerForm({
  editingId,
  busy,
  form,
  onSubmit,
  onCancelEdit,
}: McpServerFormProps) {
  const { t } = useI18n();
  const {
    name,
    onNameChange,
    transport,
    onTransportChange,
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
  const submitting = busy === "create" || busy === "update";
  const clearHeadersDisabled = headersText.trim().length > 0 || busy !== null;
  const clearEnvDisabled = envText.trim().length > 0 || busy !== null;

  return (
    <Card asChild variant="glass" className="mt-6 p-4 shadow-sm">
      <form
        data-testid="mcp-server-form"
        data-editing={editingId ? "true" : "false"}
        aria-busy={submitting}
        onSubmit={onSubmit}
      >
        <div className="flex items-center gap-2">
          <Plus className="size-3.5 text-text-tertiary" />
          <h3 className="text-[12.5px] font-semibold text-text-primary">
            {t(editingId ? "Edit MCP server" : "Add MCP server")}
          </h3>
        </div>
        <FieldGroup columns={2} className="mt-3">
          <FormField label={t("Name")} htmlFor="mcp-name-input">
            <Input
              id="mcp-name-input"
              data-testid="mcp-name-input"
              aria-label={t("MCP server name")}
              value={name}
              onChange={(event) => onNameChange(event.target.value)}
              placeholder={t("Local Notes MCP")}
              className="h-9 rounded-xl"
            />
          </FormField>
          <FormField label={t("Transport")} htmlFor="mcp-transport-select">
            <Select
              id="mcp-transport-select"
              data-testid="mcp-transport-select"
              aria-label={t("MCP transport")}
              value={transport}
              onChange={(event) =>
                onTransportChange(event.target.value as McpTransportKind)
              }
              className="h-9 w-full"
            >
              <option value="http">{t("Remote HTTP (Streamable HTTP)")}</option>
              <option value="sse">{t("Remote HTTP/SSE (legacy SSE)")}</option>
              <option value="stdio">{t("Local stdio (Control Plane managed)")}</option>
            </Select>
          </FormField>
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
                  className="h-9 rounded-xl font-mono text-[12.5px]"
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
                  className="muse-scrollbar w-full font-mono text-[12px]"
                />
              </FormField>
              <FormField
                label={t("Environment secrets (KEY=VALUE per line, encrypted in Vault)")}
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
                  className="muse-scrollbar w-full font-mono text-[12px]"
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
                  className="h-9 rounded-xl font-mono text-[12.5px]"
                />
              </FormField>
              <FormField
                label={t("Auth headers (Name: Value per line, encrypted in Vault)")}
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
                  className="muse-scrollbar w-full font-mono text-[12px]"
                />
              </FormField>
            </>
          )}
        </FieldGroup>
        {editingId && transport !== "stdio" && editingHeaderNames.length > 0 ? (
          <div className="mt-3 flex flex-col gap-1.5">
            <p className="text-[11.5px] text-text-secondary">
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
                  "text-[11.5px] font-normal text-text-secondary",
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
            <p className="text-[11.5px] text-text-secondary">
              {t("Saved Vault environment secrets: {names} — leave blank to keep them.", {
                names: editingEnvNames.join(", "),
              })}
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
                  "text-[11.5px] font-normal text-text-secondary",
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
        <div className="mt-3 flex items-center justify-end gap-2">
          {editingId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="mcp-edit-cancel"
              disabled={busy !== null}
              onClick={onCancelEdit}
              className="h-8 rounded-lg"
            >
              {t("Cancel")}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="sm"
            data-testid="mcp-submit"
            disabled={busy !== null}
            className="h-8 rounded-lg"
          >
            {submitting ? <Spinner data-icon="inline-start" /> : null}
            {t(editingId ? "Save changes" : "Add MCP server")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

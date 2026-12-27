import type { FormEvent } from "react";
import { Plus } from "lucide-react";
import type { McpTransportKind } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Textarea } from "../ui/textarea";

export interface McpServerFormProps {
  editingId: string | null;
  busy: string | null;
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
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancelEdit: () => void;
}

export function McpServerForm({
  editingId,
  busy,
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
  onSubmit,
  onCancelEdit,
}: McpServerFormProps) {
  const { t } = useI18n();

  return (
    <form
      data-testid="mcp-server-form"
      data-editing={editingId ? "true" : "false"}
      onSubmit={onSubmit}
      className="mt-6 rounded-2xl border border-fill-divider bg-fill-primary p-4 shadow-sm backdrop-blur"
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
            className="flex h-9 w-full rounded-xl border border-fill-divider bg-fill-primary px-3 text-sm text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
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
                className="muse-scrollbar w-full rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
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
                className="muse-scrollbar w-full rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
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
                className="muse-scrollbar w-full rounded-xl border border-fill-divider bg-fill-primary px-3 py-2 font-mono text-[12px] text-text-primary outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
              />
            </FormField>
          </>
        )}
      </FieldGroup>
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
          {t(editingId ? "Save changes" : "Add MCP server")}
        </Button>
      </div>
    </form>
  );
}

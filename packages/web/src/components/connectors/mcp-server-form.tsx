import type { FormEvent } from "react";
import { Plus } from "lucide-react";
import type { McpTransportKind } from "@muse/shared";
import { useI18n } from "../../lib/i18n";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { FieldGroup, FormField } from "../ui/form-field";
import { Input } from "../ui/input";
import { Select } from "../ui/select";
import { Spinner } from "../ui/spinner";
import {
  McpTransportFields,
  type McpTransportFieldsProps,
} from "./mcp-transport-fields";

export { McpTransportFields, type McpTransportFieldsProps };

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
  const { name, onNameChange, transport, onTransportChange } = form;
  const submitting = busy === "create" || busy === "update";

  return (
    <Card asChild variant="glass" className="mt-6 p-4 shadow-sm">
      <form
        data-testid="mcp-server-form"
        data-editing={editingId ? "true" : "false"}
        aria-busy={submitting}
        onSubmit={onSubmit}
      >
        <div className="flex items-center gap-2">
          <Plus aria-hidden="true" className="size-3.5 text-text-tertiary" />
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
        </FieldGroup>
        <McpTransportFields editingId={editingId} busy={busy} form={form} />
        <div className="mt-3 flex items-center justify-end gap-2">
          {editingId ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid="mcp-edit-cancel"
              disabled={busy !== null}
              onClick={onCancelEdit}
            >
              {t("Cancel")}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="sm"
            data-testid="mcp-submit"
            aria-busy={submitting}
            disabled={busy !== null}
          >
            {submitting ? <Spinner data-icon="inline-start" /> : null}
            {t(editingId ? "Save changes" : "Add MCP server")}
          </Button>
        </div>
      </form>
    </Card>
  );
}

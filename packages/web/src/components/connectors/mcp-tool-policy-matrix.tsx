import { useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Wrench } from "lucide-react";
import type { McpServerDto } from "@muse/shared";
import { mcpEffectLabel } from "../../hooks/use-mcp-connectors";
import { useI18n } from "../../lib/i18n";
import { cn } from "../../lib/utils";
import { Badge, type BadgeTone } from "../ui/badge";
import { FormField } from "../ui/form-field";
import { Select } from "../ui/select";

const effectLabel = mcpEffectLabel;

export function effectCounts(tools: McpServerDto["tools"]) {
  let allow = 0;
  let ask = 0;
  let deny = 0;
  let overridden = 0;
  for (const tool of tools) {
    if (tool.effect === "allow") allow += 1;
    else if (tool.effect === "ask") ask += 1;
    else deny += 1;
    if (tool.isOverride) overridden += 1;
  }
  return { allow, ask, deny, overridden };
}

export function effectBadgeTone(effect: "allow" | "ask" | "deny"): BadgeTone {
  switch (effect) {
    case "allow":
      return "success";
    case "deny":
      return "danger";
    default:
      return "warning";
  }
}

export function McpToolDescription({
  text,
  toolId,
  toolName,
}: {
  text: string;
  toolId: string;
  toolName: string;
}) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const ref = useRef<HTMLParagraphElement | null>(null);
  const descriptionId = `mcp-tool-description-${toolId}`;

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = () => {
      if (expanded) return;
      setCanExpand(element.scrollHeight > element.clientHeight + 1);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [text, expanded]);

  return (
    <div className="mt-1">
      <p
        id={descriptionId}
        ref={ref}
        data-testid="mcp-tool-description"
        data-expanded={expanded ? "true" : "false"}
        className={cn(
          "text-[11.5px] leading-5 text-text-secondary",
          !expanded && "line-clamp-2",
        )}
      >
        {text}
      </p>
      {canExpand ? (
        <button
          type="button"
          data-testid="mcp-tool-description-toggle"
          aria-expanded={expanded}
          aria-controls={descriptionId}
          aria-label={`${expanded ? t("Show less") : t("Show more")} · ${toolName}`}
          onClick={() => setExpanded((value) => !value)}
          className="mt-1 text-[10.5px] font-medium text-text-secondary underline-offset-2 hover:text-text-primary hover:underline"
        >
          {expanded ? t("Show less") : t("Show more")}
        </button>
      ) : null}
    </div>
  );
}

export type McpPolicyChangeHandler = (
  server: McpServerDto,
  toolRef: string,
  effect: "allow" | "ask" | "deny",
) => void | Promise<void>;

export interface McpToolPolicyMatrixProps {
  server: McpServerDto;
  busy: string | null;
  onPolicyChange: McpPolicyChangeHandler;
}

export function McpToolPolicyMatrix({
  server,
  busy,
  onPolicyChange,
}: McpToolPolicyMatrixProps) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const counts = effectCounts(server.tools);
  const matrixId = `mcp-tool-matrix-${server.id}`;

  return (
    <div className="mt-4">
      <h4 className="m-0">
        <button
          type="button"
          data-testid="mcp-tool-matrix-toggle"
          aria-expanded={expanded}
          {...(expanded ? { "aria-controls": matrixId } : {})}
          onClick={() => setExpanded((value) => !value)}
          className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-transparent px-2 py-1.5 text-left transition-colors duration-150 hover:bg-fill-secondary"
        >
          <Wrench className="size-3.5 shrink-0 text-text-tertiary" />
          <span className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-text-secondary">
            {t("Tool policy matrix")}
          </span>
          <span
            data-testid="mcp-tool-matrix-summary"
            className="ml-auto text-[10.5px] text-text-tertiary"
          >
            {t("{count} tool(s)", { count: server.tools.length })}
            {" · "}
            {t("Allow {allow} · Ask {ask} · Deny {deny}", {
              allow: counts.allow,
              ask: counts.ask,
              deny: counts.deny,
            })}
            {counts.overridden > 0
              ? ` · ${t("{count} overridden", { count: counts.overridden })}`
              : ""}
          </span>
          <ChevronDown
            className={cn(
              "size-4 shrink-0 text-text-secondary transition-transform duration-150",
              expanded && "rotate-180",
            )}
          />
        </button>
      </h4>
      {server.tools.length === 0 ? (
        <p className="mt-2 rounded-xl border border-dashed border-fill-divider px-3 py-3 text-[11.5px] text-text-tertiary">
          {t(
            "No tools discovered. Test the connection or refresh after enabling this server.",
          )}
        </p>
      ) : expanded ? (
        <div id={matrixId} className="mt-2">
          <div className="flex flex-col gap-2">
            {server.tools.map((tool) => (
              <div
                key={tool.id}
                data-testid="mcp-tool-row"
                data-tool-name={tool.name}
                data-effect={tool.effect}
                className="rounded-xl border border-fill-divider bg-fill-secondary p-3"
              >
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <code className="text-[12px] font-semibold text-text-primary">
                        {tool.name}
                      </code>
                      <Badge
                        data-testid="mcp-tool-effect-badge"
                        tone={effectBadgeTone(tool.effect)}
                        framed
                        className="uppercase"
                      >
                        {t(effectLabel(tool.effect))}
                      </Badge>
                      <Badge
                        data-testid="mcp-tool-readonly-badge"
                        tone="neutral"
                        framed
                      >
                        {t(tool.readOnly ? "Read-only hint" : "Write / unknown")}
                      </Badge>
                      {tool.isOverride ? (
                        <Badge
                          data-testid="mcp-tool-override-badge"
                          tone="accent"
                          framed
                        >
                          {t("Overridden (default {effect})", {
                            effect: t(effectLabel(tool.defaultEffect)),
                          })}
                        </Badge>
                      ) : null}
                    </div>
                    <McpToolDescription
                      text={tool.description ?? t("No description provided.")}
                      toolId={tool.id}
                      toolName={tool.name}
                    />
                    <p className="mt-1 font-mono text-[10.5px] text-text-tertiary">
                      {t("Agent tool")}: {tool.agentToolName}
                    </p>
                  </div>
                  <FormField
                    label={t("Policy")}
                    htmlFor={`mcp-tool-policy-${tool.id}`}
                    className="shrink-0"
                  >
                    <Select
                      id={`mcp-tool-policy-${tool.id}`}
                      data-testid="mcp-tool-policy"
                      aria-label={`${t("Policy")} · ${tool.name}`}
                      value={tool.effect}
                      disabled={busy !== null}
                      onChange={(event) =>
                        void onPolicyChange(
                          server,
                          tool.id,
                          event.target.value as "allow" | "ask" | "deny",
                        )
                      }
                      className="flex h-8 w-28 rounded-lg border border-fill-divider bg-fill-primary px-2 text-[12px] text-text-primary outline-none focus:border-accent"
                    >
                      <option value="allow">{t("Allow")}</option>
                      <option value="ask">{t("Ask")}</option>
                      <option value="deny">{t("Deny")}</option>
                    </Select>
                  </FormField>
                </div>
                <details className="mt-2">
                  <summary className="cursor-pointer text-[10.5px] font-medium text-text-secondary">
                    {t("Input schema")}
                  </summary>
                  <pre
                    data-testid="mcp-tool-schema"
                    className="muse-scrollbar mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-fill-primary px-2.5 py-1.5 font-mono text-[10.5px] leading-4 text-text-secondary"
                  >
                    {JSON.stringify(tool.inputSchema, null, 2)}
                  </pre>
                </details>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

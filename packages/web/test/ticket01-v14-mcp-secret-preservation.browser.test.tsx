import { useState, type FormEvent } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { McpTransportKind } from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import {
  McpServerForm,
  type McpServerFormModel,
} from "../src/components/connectors/mcp-server-form";

interface InitialFormState {
  name?: string;
  transport?: McpTransportKind;
  url?: string;
  headersText?: string;
  command?: string;
  argsText?: string;
  envText?: string;
  editingHeaderNames?: string[];
  editingEnvNames?: string[];
}

function FormHarness({
  initial = {},
  editingId = "mcp-1",
  busy = null,
  onSubmit = vi.fn(),
}: {
  initial?: InitialFormState;
  editingId?: string | null;
  busy?: string | null;
  onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
}) {
  const [name, setName] = useState(initial.name ?? "Remote Notes");
  const [transport, setTransport] = useState<McpTransportKind>(
    initial.transport ?? "http",
  );
  const [url, setUrl] = useState(initial.url ?? "https://mcp.example.com/mcp");
  const [headersText, setHeadersTextState] = useState(
    initial.headersText ?? "",
  );
  const [command, setCommand] = useState(initial.command ?? "");
  const [argsText, setArgsText] = useState(initial.argsText ?? "");
  const [envText, setEnvTextState] = useState(initial.envText ?? "");
  const [clearHeaders, setClearHeaders] = useState(false);
  const [clearEnv, setClearEnv] = useState(false);

  const form: McpServerFormModel = {
    name,
    onNameChange: setName,
    transport,
    onTransportChange: setTransport,
    url,
    onUrlChange: setUrl,
    headersText,
    onHeadersTextChange: (value) => {
      setHeadersTextState(value);
      if (value.trim().length > 0) setClearHeaders(false);
    },
    command,
    onCommandChange: setCommand,
    argsText,
    onArgsTextChange: setArgsText,
    envText,
    onEnvTextChange: (value) => {
      setEnvTextState(value);
      if (value.trim().length > 0) setClearEnv(false);
    },
    editingHeaderNames: initial.editingHeaderNames ?? [],
    editingEnvNames: initial.editingEnvNames ?? [],
    clearHeaders,
    onClearHeadersChange: setClearHeaders,
    clearEnv,
    onClearEnvChange: setClearEnv,
  };

  return (
    <McpServerForm
      editingId={editingId}
      busy={busy}
      form={form}
      onSubmit={onSubmit}
      onCancelEdit={() => undefined}
    />
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("Ticket 01 v14 McpServerForm Vault secret controls", () => {
  beforeEach(() => {
    window.localStorage.setItem("muse.locale", "en");
  });

  it("renders the glass Card wrapper, saved header notice and disabled clear control on replacement input", async () => {
    render(
      <LocaleProvider>
        <FormHarness
          initial={{ editingHeaderNames: ["Authorization", "X-Trace"] }}
        />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("mcp-server-form");
    expect(form.tagName).toBe("FORM");
    expect(form.className).toContain("rounded-2xl");
    expect(form.className).toContain("border-fill-divider");
    expect(form.className).toContain("bg-fill-primary");
    expect(form.className).toContain("backdrop-blur");

    expect(
      await screen.findByText(
        "Saved Vault headers: Authorization, X-Trace — leave blank to keep them.",
      ),
    ).toBeTruthy();
    const checkbox = screen.getByTestId("mcp-clear-headers");
    expect(checkbox.tagName).toBe("BUTTON");
    expect(checkbox.getAttribute("role")).toBe("checkbox");
    expect(checkbox.id).toBe("mcp-clear-headers");
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    expect(checkbox.hasAttribute("disabled")).toBe(false);

    const clearLabel = screen.getByText("Clear saved auth headers");
    expect(clearLabel.closest("label")?.getAttribute("for")).toBe(
      "mcp-clear-headers",
    );
    expect(clearLabel.className).toContain("cursor-pointer");

    fireEvent.click(checkbox);
    await waitFor(() =>
      expect(checkbox.getAttribute("aria-checked")).toBe("true"),
    );

    fireEvent.change(screen.getByTestId("mcp-headers-input"), {
      target: { value: "X-New: value" },
    });
    await waitFor(() => {
      expect(checkbox.getAttribute("aria-checked")).toBe("false");
      expect(checkbox.hasAttribute("disabled")).toBe(true);
      expect(clearLabel.className).toContain("cursor-not-allowed");
      expect(clearLabel.className).toContain("opacity-60");
    });
  });

  it("renders the stdio saved env notice and disables env clearing when replacement text is typed", async () => {
    render(
      <LocaleProvider>
        <FormHarness
          editingId="mcp-2"
          initial={{
            name: "Local Notes",
            transport: "stdio",
            url: "",
            command: "node",
            editingEnvNames: ["MCP_TOKEN", "MCP_SECRET"],
          }}
        />
      </LocaleProvider>,
    );

    expect(
      await screen.findByText(
        "Saved Vault environment secrets: MCP_TOKEN, MCP_SECRET — leave blank to keep them.",
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId("mcp-clear-headers")).toBeNull();

    const checkbox = screen.getByTestId("mcp-clear-env");
    expect(checkbox.tagName).toBe("BUTTON");
    expect(checkbox.getAttribute("role")).toBe("checkbox");
    expect(checkbox.id).toBe("mcp-clear-env");
    expect(checkbox.getAttribute("aria-checked")).toBe("false");
    expect(checkbox.hasAttribute("disabled")).toBe(false);

    const clearLabel = screen.getByText("Clear saved environment secrets");
    expect(clearLabel.closest("label")?.getAttribute("for")).toBe(
      "mcp-clear-env",
    );

    fireEvent.click(checkbox);
    await waitFor(() =>
      expect(checkbox.getAttribute("aria-checked")).toBe("true"),
    );

    fireEvent.change(screen.getByTestId("mcp-env-input"), {
      target: { value: "MCP_TOKEN=replacement" },
    });
    await waitFor(() => {
      expect(checkbox.getAttribute("aria-checked")).toBe("false");
      expect(checkbox.hasAttribute("disabled")).toBe(true);
      expect(clearLabel.className).toContain("cursor-not-allowed");
      expect(clearLabel.className).toContain("opacity-60");
    });
  });

  it("sets aria-busy and renders the inline Spinner while creating or updating", () => {
    const { rerender } = render(
      <LocaleProvider>
        <FormHarness busy="update" />
      </LocaleProvider>,
    );
    const form = screen.getByTestId("mcp-server-form");
    expect(form.getAttribute("aria-busy")).toBe("true");
    const submit = screen.getByTestId("mcp-submit");
    expect(submit.hasAttribute("disabled")).toBe(true);
    const spinner = submit.querySelector('svg[data-icon="inline-start"]');
    expect(spinner).toBeTruthy();
    expect(spinner?.getAttribute("class") ?? "").toContain("animate-spin");

    rerender(
      <LocaleProvider>
        <FormHarness busy={null} />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("mcp-server-form").getAttribute("aria-busy")).toBe(
      "false",
    );
    expect(
      within(screen.getByTestId("mcp-submit")).queryByText("Save changes"),
    ).toBeTruthy();
  });

  it("renders saved header and env notices plus clear labels in zh-CN", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const { rerender } = render(
      <LocaleProvider>
        <FormHarness initial={{ editingHeaderNames: ["Authorization"] }} />
      </LocaleProvider>,
    );
    expect(
      await screen.findByText(
        "已保存的凭证库请求头：Authorization —— 留空将保留它们。",
      ),
    ).toBeTruthy();
    expect(screen.getByText("清除已保存的认证请求头")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <FormHarness
          key="stdio-zh"
          editingId="mcp-2"
          initial={{
            name: "Local Notes",
            transport: "stdio",
            url: "",
            command: "node",
            editingEnvNames: ["MCP_TOKEN"],
          }}
        />
      </LocaleProvider>,
    );
    expect(
      await screen.findByText(
        "已保存的凭证库环境密钥：MCP_TOKEN —— 留空将保留它们。",
      ),
    ).toBeTruthy();
    expect(screen.getByText("清除已保存的环境密钥")).toBeTruthy();
  });
});

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Trash2 } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../src/lib/i18n";
import { ConfirmDialog } from "../src/components/ui/confirm-dialog";
import { SystemFileDeleteDialog } from "../src/components/system-files/system-file-dialogs";
import {
  SlashCommandMenu,
  type SlashCommandMenuEntry,
} from "../src/components/common/slash-command-menu";
import {
  BrowserSettingsPanel,
  VaultSettingsPanel,
} from "../src/components/settings/settings-panels";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const SLASH_ENTRIES: SlashCommandMenuEntry[] = [
  {
    name: "status",
    command: "/status",
    description: "Show current session status",
    categoryLabel: "Session",
  },
  {
    name: "usage",
    command: "/usage",
    argsHint: "on | off",
    description: "Toggle usage display",
    categoryLabel: "Session",
  },
  {
    name: "activity",
    command: "/activity",
    description: "Open the Activity panel",
    categoryLabel: "View",
    categoryTone: "accent",
  },
];

describe("Ticket 02 v15 ConfirmDialog and SystemFileDeleteDialog", () => {
  it("supports confirmIcon, confirmDisabled, aria-busy spinner, dismissal blocking, and custom testIds", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    const { rerender } = render(
      <ConfirmDialog
        open
        title="Delete item?"
        description="This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        confirmIcon={<Trash2 data-icon="inline-start" />}
        onConfirm={onConfirm}
        onCancel={onCancel}
        confirmTestId="custom-confirm"
        cancelTestId="custom-cancel"
      />,
    );

    const idleConfirm = screen.getByTestId("custom-confirm");
    const idleCancel = screen.getByTestId("custom-cancel");
    expect(idleConfirm.getAttribute("aria-busy")).toBe("false");
    expect(idleConfirm.hasAttribute("disabled")).toBe(false);
    expect(idleCancel.hasAttribute("disabled")).toBe(false);
    const idleIcon = idleConfirm.querySelector('svg[data-icon="inline-start"]');
    expect(idleIcon).not.toBeNull();
    expect(idleIcon?.getAttribute("class") ?? "").not.toContain("animate-spin");

    fireEvent.click(idleConfirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <ConfirmDialog
        open
        title="Delete item?"
        description="This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        confirmIcon={<Trash2 data-icon="inline-start" />}
        confirmDisabled
        onConfirm={onConfirm}
        onCancel={onCancel}
        confirmTestId="custom-confirm"
        cancelTestId="custom-cancel"
      />,
    );

    const disabledConfirm = screen.getByTestId("custom-confirm");
    const enabledCancel = screen.getByTestId("custom-cancel");
    expect(disabledConfirm.hasAttribute("disabled")).toBe(true);
    expect(enabledCancel.hasAttribute("disabled")).toBe(false);
    fireEvent.click(disabledConfirm);
    expect(onConfirm).toHaveBeenCalledTimes(1);
    fireEvent.click(enabledCancel);
    expect(onCancel).toHaveBeenCalledTimes(2);

    rerender(
      <ConfirmDialog
        open
        title="Delete item?"
        description="This action cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        confirmIcon={<Trash2 data-icon="inline-start" />}
        busy
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    const busyConfirm = screen.getByTestId("confirm-dialog-confirm");
    const busyCancel = screen.getByTestId("confirm-dialog-cancel");
    expect(busyConfirm.getAttribute("aria-busy")).toBe("true");
    expect(busyConfirm.hasAttribute("disabled")).toBe(true);
    expect(busyCancel.hasAttribute("disabled")).toBe(true);
    expect(
      busyConfirm
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");

    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.click(screen.getByTestId("confirm-dialog"));
    expect(onCancel).toHaveBeenCalledTimes(2);

    // Block-level ReactNode description renders inside a <div>, never an invalid nested <p>
    rerender(
      <ConfirmDialog
        open
        title="Delete workspace?"
        description={<div data-testid="block-desc">Line 1</div>}
        confirmLabel="Delete"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    const blockDesc = screen.getByTestId("block-desc");
    expect(blockDesc.parentElement?.tagName).toBe("DIV");
  });

  it("composes ConfirmDialog inside SystemFileDeleteDialog with preserved testIds and core guard", () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <SystemFileDeleteDialog
          target={{ name: "draft.md", path: "draft.md", kind: "file", isCore: false }}
          busy={false}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      </LocaleProvider>,
    );

    expect(screen.getByTestId("system-file-delete-dialog")).toBeTruthy();
    const confirmBtn = screen.getByTestId("system-file-delete-confirm");
    const cancelBtn = screen.getByTestId("system-file-delete-cancel");
    expect(confirmBtn.getAttribute("aria-busy")).toBe("false");
    expect(confirmBtn.hasAttribute("disabled")).toBe(false);
    expect(cancelBtn.hasAttribute("disabled")).toBe(false);
    expect(confirmBtn.querySelector('svg[data-icon="inline-start"]')).not.toBeNull();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <SystemFileDeleteDialog
          target={{ name: "SOUL.md", path: "SOUL.md", kind: "file", isCore: true }}
          busy={false}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      </LocaleProvider>,
    );
    expect(
      screen.getByTestId("system-file-delete-confirm").hasAttribute("disabled"),
    ).toBe(true);

    rerender(
      <LocaleProvider>
        <SystemFileDeleteDialog
          target={{ name: "draft.md", path: "draft.md", kind: "file", isCore: false }}
          busy
          onClose={onClose}
          onConfirm={onConfirm}
        />
      </LocaleProvider>,
    );
    const busyConfirm = screen.getByTestId("system-file-delete-confirm");
    expect(busyConfirm.getAttribute("aria-busy")).toBe("true");
    expect(busyConfirm.hasAttribute("disabled")).toBe(true);
    expect(
      busyConfirm
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");
    fireEvent.keyDown(document.body, { key: "Escape" });
    fireEvent.click(screen.getByTestId("system-file-delete-dialog"));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("Ticket 02 v15 SlashCommandMenu resting-pointer stability", () => {
  it("ignores resting-pointer mouseEnter on open, tracks real pointer movement, and resets on reopen", () => {
    const onSelect = vi.fn();
    const onHover = vi.fn();

    const { rerender } = render(
      <SlashCommandMenu
        open
        items={SLASH_ENTRIES}
        activeIndex={0}
        onSelect={onSelect}
        onHover={onHover}
      />,
    );

    let items = screen.getAllByTestId("slash-command-item");
    fireEvent.mouseEnter(items[2]!);
    expect(onHover).not.toHaveBeenCalled();

    fireEvent.pointerMove(items[2]!, { clientX: 120, clientY: 220 });
    fireEvent.pointerMove(items[2]!, { clientX: 120, clientY: 220 });
    expect(onHover).not.toHaveBeenCalled();

    fireEvent.pointerMove(items[2]!, { clientX: 136, clientY: 224 });
    expect(onHover).toHaveBeenCalledTimes(1);
    expect(onHover).toHaveBeenLastCalledWith(2);

    fireEvent.mouseEnter(items[0]!);
    expect(onHover).toHaveBeenCalledTimes(2);
    expect(onHover).toHaveBeenLastCalledWith(0);

    rerender(
      <SlashCommandMenu
        open={false}
        items={SLASH_ENTRIES}
        activeIndex={0}
        onSelect={onSelect}
        onHover={onHover}
      />,
    );
    rerender(
      <SlashCommandMenu
        open
        items={SLASH_ENTRIES}
        activeIndex={0}
        onSelect={onSelect}
        onHover={onHover}
      />,
    );

    items = screen.getAllByTestId("slash-command-item");
    fireEvent.mouseEnter(items[1]!);
    expect(onHover).toHaveBeenCalledTimes(2);

    fireEvent.pointerMove(items[1]!, { clientX: 140, clientY: 240 });
    expect(onHover).toHaveBeenCalledTimes(2);
    fireEvent.pointerMove(items[1]!, { clientX: 148, clientY: 244 });
    expect(onHover).toHaveBeenCalledTimes(3);
    expect(onHover).toHaveBeenLastCalledWith(1);

    // Touch pointerMove must not arm mouse-hover tracking
    rerender(
      <SlashCommandMenu
        open={false}
        items={SLASH_ENTRIES}
        activeIndex={0}
        onSelect={onSelect}
        onHover={onHover}
      />,
    );
    rerender(
      <SlashCommandMenu
        open
        items={SLASH_ENTRIES}
        activeIndex={0}
        onSelect={onSelect}
        onHover={onHover}
      />,
    );
    items = screen.getAllByTestId("slash-command-item");
    fireEvent.pointerMove(items[1]!, {
      pointerType: "touch",
      clientX: 10,
      clientY: 10,
    });
    fireEvent.pointerMove(items[1]!, {
      pointerType: "touch",
      clientX: 40,
      clientY: 40,
    });
    fireEvent.mouseEnter(items[2]!);
    expect(onHover).toHaveBeenCalledTimes(3);

    // Arm via mouse movement, then simulate keyboard activeIndex change & list shrink:
    // synthetic mouseEnter from layout shift must be ignored until pointer moves again.
    fireEvent.pointerMove(items[1]!, {
      pointerType: "mouse",
      clientX: 150,
      clientY: 250,
    });
    fireEvent.pointerMove(items[1]!, {
      pointerType: "mouse",
      clientX: 162,
      clientY: 256,
    });
    expect(onHover).toHaveBeenCalledTimes(4);

    rerender(
      <SlashCommandMenu
        open
        items={SLASH_ENTRIES.slice(0, 2)}
        activeIndex={0}
        onSelect={onSelect}
        onHover={onHover}
      />,
    );
    items = screen.getAllByTestId("slash-command-item");
    fireEvent.mouseEnter(items[1]!);
    expect(onHover).toHaveBeenCalledTimes(4);
  });
});

describe("Ticket 02 v15 BrowserSettingsPanel and VaultSettingsPanel shadcn/ui controls", () => {
  it("renders BrowserSettingsPanel open-browser action as a shadcn Button and dispatches muse-open-browser", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const onOpenBrowser = vi.fn();
    window.addEventListener("muse-open-browser", onOpenBrowser);
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url === "/api/settings/browser-permissions") {
          return Promise.resolve(
            jsonResponse({
              permissions: {
                visit: "allow",
                form: "ask",
                download: "ask",
                upload: "ask",
                credentials: "ask",
              },
            }),
          );
        }
        if (url.startsWith("/api/browser/state")) {
          return Promise.resolve(
            jsonResponse({
              browser: {
                available: true,
                availability: "available",
                activeRunId: null,
                activeThreadId: null,
                url: "",
                title: "",
                takeoverActive: false,
                tabs: [],
              },
            }),
          );
        }
        return Promise.resolve(jsonResponse({}));
      }),
    );

    try {
      render(
        <LocaleProvider>
          <BrowserSettingsPanel />
        </LocaleProvider>,
      );

      const openButton = await screen.findByTestId("settings-open-browser");
      expect(openButton.tagName).toBe("BUTTON");
      expect(openButton.className).toContain("rounded-full");
      expect(openButton.className).toContain("h-8");
      fireEvent.click(openButton);
      expect(onOpenBrowser).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("muse-open-browser", onOpenBrowser);
    }
  });

  it("uses shadcn FieldGroup/FormField/Input/Button/Spinner in VaultSettingsPanel and localizes vault-notice", async () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const pendingCreate = deferred<Response>();
    let createAttempt = 0;
    const deletedIds: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/settings/models") {
          return Promise.resolve(jsonResponse({ providers: [], routes: {} }));
        }
        if (url === "/api/connectors") {
          return Promise.resolve(jsonResponse({ connectors: [] }));
        }
        if (url === "/api/connectors/mcp") {
          return Promise.resolve(jsonResponse({ servers: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "GET") {
          return Promise.resolve(jsonResponse({ standInTokens: [] }));
        }
        if (url === "/api/sentinel/standin-tokens" && method === "POST") {
          createAttempt += 1;
          if (createAttempt === 1) return pendingCreate.promise;
          return Promise.resolve(
            jsonResponse(
              {
                error: {
                  code: "INVALID_STANDIN_HOST",
                  message: "At least one allowed host is required",
                },
              },
              400,
            ),
          );
        }
        if (
          url.startsWith("/api/sentinel/standin-tokens/") &&
          method === "DELETE"
        ) {
          deletedIds.push(url.split("/").pop() ?? "");
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        return Promise.resolve(jsonResponse({ credentials: [] }));
      }),
    );

    render(
      <LocaleProvider>
        <VaultSettingsPanel />
      </LocaleProvider>,
    );

    fireEvent.click(await screen.findByTestId("standin-open-add"));
    const form = await screen.findByTestId("standin-token-form");
    const inputIds = [
      "standin-label-input",
      "standin-hosts-input",
      "standin-scope-input",
      "standin-name-input",
    ];
    for (const testId of inputIds) {
      const input = screen.getByTestId(testId);
      expect(input.id).toBe(testId);
      expect(form.querySelector(`label[for="${testId}"]`)).not.toBeNull();
    }

    fireEvent.change(screen.getByTestId("standin-label-input"), {
      target: { value: "GitHub token" },
    });
    fireEvent.change(screen.getByTestId("standin-hosts-input"), {
      target: { value: "api.github.com" },
    });
    fireEvent.change(screen.getByTestId("standin-scope-input"), {
      target: { value: "vault" },
    });
    fireEvent.change(screen.getByTestId("standin-name-input"), {
      target: { value: "github_pat" },
    });
    fireEvent.submit(form);

    const submitBtn = screen.getByTestId("standin-submit");
    await waitFor(() => expect(submitBtn.getAttribute("aria-busy")).toBe("true"));
    expect(submitBtn.hasAttribute("disabled")).toBe(true);
    expect(
      submitBtn
        .querySelector('svg[data-icon="inline-start"]')
        ?.getAttribute("class") ?? "",
    ).toContain("animate-spin");

    pendingCreate.resolve(
      jsonResponse({
        standInToken: {
          id: "st-1",
          label: "GitHub token",
          tokenPrefix: "muse_st_abc123",
          allowedHosts: ["api.github.com"],
          allowedMethods: null,
          vaultScope: "vault",
          vaultName: "github_pat",
          createdAt: "2026-01-01T00:00:00.000Z",
          token: "muse_st_abc123_secret",
        },
      }),
    );

    const row = await screen.findByTestId("standin-token-row");
    expect(row.textContent).toContain("GitHub token");
    expect(screen.getByTestId("vault-notice").textContent).toContain(
      "替身令牌已创建（muse_st_abc123…）",
    );

    const deleteBtn = screen.getByTestId("standin-delete");
    expect(deleteBtn.getAttribute("aria-label")).toBe("删除");
    expect(deleteBtn.className).toContain("text-text-destructive");
    expect(deleteBtn.className).toContain("size-7");
    fireEvent.click(deleteBtn);

    await waitFor(() =>
      expect(screen.queryByTestId("standin-token-row")).toBeNull(),
    );
    expect(deletedIds).toEqual(["st-1"]);

    fireEvent.click(screen.getByTestId("standin-open-add"));
    const retryForm = await screen.findByTestId("standin-token-form");
    fireEvent.change(screen.getByTestId("standin-label-input"), {
      target: { value: "Bad token" },
    });
    fireEvent.change(screen.getByTestId("standin-hosts-input"), {
      target: { value: "invalid" },
    });
    fireEvent.change(screen.getByTestId("standin-scope-input"), {
      target: { value: "vault" },
    });
    fireEvent.change(screen.getByTestId("standin-name-input"), {
      target: { value: "bad_secret" },
    });
    fireEvent.submit(retryForm);

    await waitFor(() =>
      expect(screen.getByTestId("vault-notice").textContent).toContain(
        "至少需要填写一个允许的主机",
      ),
    );
  });
});

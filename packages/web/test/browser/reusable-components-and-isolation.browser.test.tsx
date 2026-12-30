import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { Inbox } from "lucide-react";
import type { ActiveRunSummary, ArtifactDto } from "@muse/shared";
import { AuthScreen } from "../../src/components/auth-screen";
import { BrandMark } from "../../src/components/brand-mark";
import { ApprovalBatchBar } from "../../src/components/common/approval-batch-bar";
import { ContextPanel } from "../../src/components/common/context-panel";
import { DockedDiscussionLayout } from "../../src/components/common/docked-discussion-layout";
import { PolicyEffectSelect } from "../../src/components/common/policy-effect-select";
import { SpaceActionDialogs } from "../../src/components/common/space-action-dialogs";
import { SpaceWorkspace } from "../../src/components/common/space-workspace";
import { GooglePermissionsCard } from "../../src/components/connectors/google-permissions-card";
import { McpToolPolicyMatrix } from "../../src/components/connectors/mcp-tool-policy-matrix";
import { buildArtifactCardMenuItems } from "../../src/components/library/artifact-card-menu";
import { ArtifactDocumentStage } from "../../src/components/library/artifact-document-stage";
import { ArtifactGridCard } from "../../src/components/library/artifact-grid-card";
import { LibraryToolbar } from "../../src/components/library/library-toolbar";
import { RenameSpaceDialog } from "../../src/components/library/space-dialogs";
import { SentinelPolicyForm } from "../../src/components/sentinel/sentinel-policy-form";
import { BrowserSettingsPanel } from "../../src/components/settings/browser-settings-panel";
import { PermissionsConnectorItemDetail } from "../../src/components/settings/permissions/permissions-connector-item-detail";
import { UsageBudgetForm as SettingsUsageBudgetForm } from "../../src/components/settings/usage-budget-form";
import { UsageBreakdownList } from "../../src/components/settings/usage-breakdown-list";
import { VaultStoredCredentialsGroup } from "../../src/components/settings/vault-subviews";
import { ShellMobileHeader } from "../../src/components/shell/shell-mobile-chrome";
import { ShellSpaceStage } from "../../src/components/shell/shell-space-stage";
import { Sidebar } from "../../src/components/sidebar";
import { SidebarMainNav } from "../../src/components/sidebar/sidebar-main-nav";
import { Button } from "../../src/components/ui/button";
import { EmptyState } from "../../src/components/ui/empty-state";
import { SelectionToolbar } from "../../src/components/ui/selection-toolbar";
import { UsageBudgetForm as ViewUsageBudgetForm } from "../../src/components/usage/usage-budget-form";
import { useSpaceActions } from "../../src/hooks/use-space-actions";
import { useTransientToast } from "../../src/hooks/use-transient-toast";
import { LocaleProvider } from "../../src/lib/i18n";
import { buildSpaceMenuItems } from "../../src/lib/space-menu-items";

afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.classList.remove("dark");
  window.localStorage.clear();
  await page.viewport(1280, 900);
});

describe("Slice 1: P0 Dark-mode semantic tokens, SelectionToolbar & Sidebar backdrop", () => {
  it("renders BrandMark with semantic text-primary-foreground and ring-fill-divider so icon stays legible in light and dark modes", () => {
    const { container } = render(<BrandMark />);
    const badge = container.querySelector("span[aria-hidden='true']") as HTMLElement;
    expect(badge.className).toContain("text-primary-foreground");
    expect(badge.className).toContain("ring-fill-divider");
    expect(badge.className).not.toContain("text-white");
    expect(badge.className).not.toContain("ring-black/5");

    expect(getComputedStyle(badge).color).toBe("rgb(255, 255, 255)");

    document.documentElement.classList.add("dark");
    expect(getComputedStyle(badge).color).toBe("rgb(17, 17, 18)");
  });

  it("renders primary and danger Buttons with semantic foreground tokens and dark-mode contrast", async () => {
    render(
      <div>
        <Button variant="primary" size="sm" data-testid="btn-primary">
          Save
        </Button>
        <Button variant="danger" size="sm" data-testid="btn-danger">
          Delete
        </Button>
      </div>,
    );
    const primary = screen.getByTestId("btn-primary");
    const danger = screen.getByTestId("btn-danger");

    expect(primary.className).toContain("text-accent-foreground");
    expect(primary.className).not.toContain("text-white");
    expect(danger.className).toContain("text-destructive-foreground");
    expect(danger.className).not.toContain("text-white");

    expect(getComputedStyle(primary).color).toBe("rgb(255, 255, 255)");
    expect(getComputedStyle(danger).color).toBe("rgb(255, 255, 255)");

    document.documentElement.classList.add("dark");
    await waitFor(() => {
      expect(getComputedStyle(primary).color).toBe("rgb(255, 255, 255)");
      // On dark #ff7a88 destructive fill, text must flip to dark #111112 for contrast.
      expect(getComputedStyle(danger).color).toBe("rgb(17, 17, 18)");
    });
  });

  it("renders SelectionToolbar delete action using ghost-destructive variant without manual hover overrides", () => {
    const onDelete = vi.fn();
    render(
      <SelectionToolbar
        selectedCount={2}
        selectedLabel="2 selected"
        allSelected={false}
        selectAllLabel="Select all"
        deselectAllLabel="Deselect all"
        deleteLabel="Delete"
        onSelectAll={() => undefined}
        onDeselectAll={() => undefined}
        onDelete={onDelete}
      />,
    );
    const del = screen.getByTestId("selection-toolbar-delete");
    expect(del.className).toContain("text-text-destructive");
    expect(del.className).toContain("hover:bg-fill-secondary");
    expect(del.className).not.toContain("hover:bg-[color-mix");
    fireEvent.click(del);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it("does not render a duplicate mobile backdrop inside standalone Sidebar", async () => {
    await page.viewport(390, 844);
    window.localStorage.setItem("muse.locale", "en");
    render(
      <LocaleProvider>
        <Sidebar
          collapsed={false}
          activeView="main"
          activeThreadId="main"
          threads={[]}
          activeRuns={[]}
          keepPanelOpen={false}
          showArchived={false}
          onKeepPanelOpenChange={() => undefined}
          onShowArchivedChange={() => undefined}
          libraryFilter="web"
          onLibraryFilterChange={() => undefined}
          onClose={() => undefined}
          onSelect={() => undefined}
          onSelectThread={() => undefined}
          onCreateSideThread={() => undefined}
          onRenameThread={() => undefined}
          onTogglePinThread={() => undefined}
          onArchiveThread={() => undefined}
          onDeleteThread={() => undefined}
        />
      </LocaleProvider>,
    );
    expect(
      screen.queryByRole("button", { name: /Close navigation|关闭导航/ }),
    ).toBeNull();
  });
});

describe("Slice 2: EmptyState variants and settings empty-state migrations", () => {
  it("supports default, dashed, and subtle variants on EmptyState", () => {
    render(
      <div>
        <EmptyState
          testId="empty-default"
          icon={Inbox}
          title="Default title"
          description="Default desc"
        />
        <EmptyState
          testId="empty-dashed"
          variant="dashed"
          title="Dashed title"
          description="Dashed desc"
        />
        <EmptyState
          testId="empty-subtle"
          variant="subtle"
          description="Subtle desc"
        />
      </div>,
    );
    const dashed = screen.getByTestId("empty-dashed");
    expect(dashed.className).toContain("rounded-2xl");
    expect(dashed.className).toContain("border-dashed");
    expect(dashed.className).toContain("border-fill-divider");
    expect(dashed.className).toContain("px-6");
    expect(dashed.className).toContain("py-8");

    const subtle = screen.getByTestId("empty-subtle");
    expect(subtle.getAttribute("data-variant")).toBe("subtle");
    expect(subtle.textContent).toContain("Subtle desc");
    expect(subtle.className).not.toContain("py-10");
  });

  it("uses EmptyState subtle variant in UsageBreakdownList and VaultStoredCredentialsGroup", () => {
    window.localStorage.setItem("muse.locale", "en");
    render(
      <LocaleProvider>
        <UsageBreakdownList byDay={[]} byModel={[]} byThread={[]} />
        <VaultStoredCredentialsGroup
          maskedKeys={[]}
          connectors={{ connectors: [] } as never}
          mcp={{ servers: [] } as never}
        />
      </LocaleProvider>,
    );
    const subtleEmpties = document.querySelectorAll('[data-slot="empty-state"][data-variant="subtle"]');
    expect(subtleEmpties.length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("No usage recorded yet.")).toBeTruthy();
    expect(screen.getByText("No key stored")).toBeTruthy();
  });
});

const SAMPLE_SPACE: ArtifactDto = {
  id: "space-pure-1",
  title: "Sprint Board",
  fileName: "sprint-board.html",
  kind: "code",
  mimeType: "text/html",
  size: 512,
  threadId: "main",
  runId: "run-1",
  pinned: true,
  icon: "checklist",
  createdAt: "2026-12-30T10:00:00.000Z",
  updatedAt: "2026-12-30T10:00:00.000Z",
};

const SAMPLE_DOC: ArtifactDto = {
  id: "doc-pure-1",
  title: "Design Notes",
  fileName: "design-notes.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 256,
  threadId: "main",
  runId: "run-1",
  createdAt: "2026-12-30T10:00:00.000Z",
  updatedAt: "2026-12-30T10:00:00.000Z",
};

describe("Slice 3: Pure SpaceWorkspace, Artifact Rename menu & Space dialogs", () => {
  it("keeps SpaceWorkspace pure presentational with allow-forms sandbox and prop-driven share/download/toast", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const onShare = vi.fn();
    const onDownload = vi.fn();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const props: Record<string, unknown> = {
      artifact: SAMPLE_SPACE,
      srcDoc: "<html><body><form><input /></form></body></html>",
      loading: false,
      error: null,
      saveStatus: "idle",
      iframeRef: createRef<HTMLIFrameElement>(),
      sideChatOpen: false,
      onToggleSideChat: () => undefined,
      onClose: () => undefined,
      onShare,
      onDownload,
      toastMessage: "Link copied",
    };

    render(
      <LocaleProvider>
        <SpaceWorkspace {...(props as never)} />
      </LocaleProvider>,
    );

    const frame = screen.getByTestId("artifact-preview-html");
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(screen.getByTestId("space-workspace-toast").textContent).toBe("Link copied");

    fireEvent.click(screen.getByTestId("space-workspace-more"));
    fireEvent.click(await screen.findByTestId("space-menu-share"));
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(writeText).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("space-workspace-more"));
    fireEvent.click(await screen.findByTestId("space-menu-download"));
    expect(onDownload).toHaveBeenCalledTimes(1);
  });

  it("includes Rename action in buildArtifactCardMenuItems for non-HTML Artifacts when onRename is provided", () => {
    const items = buildArtifactCardMenuItems({
      artifact: SAMPLE_DOC,
      isHtml: false,
      t: (key) => key,
      onRename: () => undefined,
    });
    expect(items.some((item) => item.id === "rename" && item.testId === "library-artifact-menu-rename")).toBe(true);
    expect(items.some((item) => item.id === "download")).toBe(true);
    expect(items.some((item) => item.id === "icon")).toBe(false);
  });

  it("relies on ModalDialog size='sm' in RenameSpaceDialog without duplicating border/bg/shadow", () => {
    window.localStorage.setItem("muse.locale", "en");
    render(
      <LocaleProvider>
        <RenameSpaceDialog
          open
          initialTitle="Sprint Board"
          onClose={() => undefined}
          onConfirm={() => undefined}
        />
      </LocaleProvider>,
    );
    const dialog = screen.getByTestId("rename-space-dialog");
    const panel = dialog.querySelector("section") as HTMLElement;
    expect(panel.className).toContain("max-w-[420px]");
    expect(panel.className).not.toContain("border-fill-divider");
  });

  it("manages transient toast timers via useTransientToast", async () => {
    function Harness() {
      const toast = useTransientToast(60);
      return (
        <div>
          <button type="button" data-testid="toast-show" onClick={() => toast.show("Copied")}>
            Show
          </button>
          <button type="button" data-testid="toast-clear" onClick={toast.clear}>
            Clear
          </button>
          <span data-testid="toast-value">{toast.message ?? ""}</span>
        </div>
      );
    }
    render(<Harness />);
    expect(screen.getByTestId("toast-value").textContent).toBe("");
    fireEvent.click(screen.getByTestId("toast-show"));
    expect(screen.getByTestId("toast-value").textContent).toBe("Copied");
    await waitFor(() =>
      expect(screen.getByTestId("toast-value").textContent).toBe(""),
    );
    fireEvent.click(screen.getByTestId("toast-show"));
    fireEvent.click(screen.getByTestId("toast-clear"));
    expect(screen.getByTestId("toast-value").textContent).toBe("");
  });

  it("coordinates rename, icon change, and delete flows through useSpaceActions and SpaceActionDialogs", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const onRename = vi.fn(async (_id: string, title: string) => ({ ...SAMPLE_SPACE, title }));
    const onChangeIcon = vi.fn(async (_id: string, icon: ArtifactDto["icon"]) => ({ ...SAMPLE_SPACE, icon }));
    const onDelete = vi.fn(async () => true);

    function Harness() {
      const actions = useSpaceActions({ onRename, onChangeIcon, onDelete });
      return (
        <>
          <button type="button" data-testid="open-rename" onClick={() => actions.openRename(SAMPLE_SPACE)}>
            Rename
          </button>
          <button type="button" data-testid="open-icon" onClick={() => actions.openChangeIcon(SAMPLE_SPACE)}>
            Icon
          </button>
          <button type="button" data-testid="open-delete" onClick={() => actions.openDelete(SAMPLE_SPACE)}>
            Delete
          </button>
          <SpaceActionDialogs
            renameTarget={actions.renameTarget}
            iconTarget={actions.iconTarget}
            deleteTarget={actions.deleteTarget}
            busy={actions.dialogBusy}
            deleteTestId="harness-delete-dialog"
            onCloseRename={actions.closeRename}
            onConfirmRename={actions.confirmRename}
            onCloseChangeIcon={actions.closeChangeIcon}
            onConfirmChangeIcon={actions.confirmChangeIcon}
            onCloseDelete={actions.closeDelete}
            onConfirmDelete={actions.confirmDelete}
          />
        </>
      );
    }

    render(
      <LocaleProvider>
        <Harness />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("open-rename"));
    const input = (await screen.findByTestId("rename-space-input")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Renamed Board" } });
    fireEvent.click(screen.getByTestId("rename-space-submit"));
    await waitFor(() => expect(onRename).toHaveBeenCalledWith(SAMPLE_SPACE.id, "Renamed Board"));
    await waitFor(() => expect(screen.queryByTestId("rename-space-dialog")).toBeNull());

    fireEvent.click(screen.getByTestId("open-icon"));
    fireEvent.click(await screen.findByTestId("space-icon-option-rocket"));
    fireEvent.click(screen.getByTestId("change-space-icon-submit"));
    await waitFor(() => expect(onChangeIcon).toHaveBeenCalledWith(SAMPLE_SPACE.id, "rocket"));

    fireEvent.click(screen.getByTestId("open-delete"));
    fireEvent.click(await screen.findByTestId("harness-delete-dialog-confirm"));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(SAMPLE_SPACE.id));

    const menuItems = buildSpaceMenuItems({
      t: (k) => k,
      pinned: false,
      testIdPrefix: "custom-space",
      includeOpen: true,
      includeShare: true,
      includeTogglePin: true,
      includeDelete: true,
    });
    expect(menuItems.map((i) => i.testId)).toEqual([
      "custom-space-open",
      "custom-space-share",
      "custom-space-pin",
      "custom-space-delete",
    ]);
    expect(menuItems.find((i) => i.id === "pin")?.label).toBe("Pin to sidebar");
  });
});

describe("Slice 4: Forms, Icons & Controls shadcn compliance", () => {
  it("renders AuthScreen setup form with InputGroup controls, invalid Field state, and Separator", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ available: false }), { status: 200 })),
    );
    render(
      <LocaleProvider>
        <AuthScreen mode="setup" onSuccess={() => undefined} />
      </LocaleProvider>,
    );

    const passInput = document.getElementById("owner-passphrase") as HTMLInputElement;
    const confirmInput = document.getElementById("owner-passphrase-confirm") as HTMLInputElement;
    expect(passInput.getAttribute("data-slot")).toBe("input-group-control");
    expect(passInput.closest('[data-slot="input-group"]')).toBeTruthy();
    expect(confirmInput.getAttribute("data-slot")).toBe("input-group-control");
    expect(confirmInput.closest('[data-slot="input-group"]')).toBeTruthy();

    // Separator primitive instead of raw border-t on the security summary list
    expect(screen.getAllByRole("separator").length).toBeGreaterThanOrEqual(1);

    // Submitting short passphrase marks Field invalid
    fireEvent.change(passInput, { target: { value: "short" } });
    fireEvent.submit(passInput.closest("form")!);
    await waitFor(() => {
      const field = passInput.closest('[data-slot="field"]');
      expect(field?.getAttribute("data-invalid")).toBe("true");
    });
  });

  it("renders ContextPanel search field with InputGroup variant='search'", () => {
    render(
      <ContextPanel
        variant="chat"
        collapsed={false}
        ariaLabel="Side Chats"
        searchValue=""
        onSearchChange={() => undefined}
        searchPlaceholder="Search"
        searchTestId="context-panel-search"
      >
        <div>Body</div>
      </ContextPanel>,
    );
    const input = screen.getByTestId("context-panel-search");
    expect(input.getAttribute("data-slot")).toBe("input-group-control");
    const group = input.closest('[data-slot="input-group"]');
    expect(group).toBeTruthy();
    expect(group?.querySelector('[data-slot="input-group-addon"][data-align="start"]')).toBeTruthy();
  });

  it("renders SidebarMainNav Activity icon with data-icon='inline-start' and no manual size-3.5", () => {
    window.localStorage.setItem("muse.locale", "en");
    const mainRun: ActiveRunSummary = {
      id: "run-1",
      threadId: "main",
      status: "running",
      title: "Checking",
      startedAt: "2026-12-30T10:00:00.000Z",
    } as ActiveRunSummary;
    render(
      <LocaleProvider>
        <SidebarMainNav
          activeView="main"
          activeThreadId="main"
          mainRun={mainRun}
          onSelectMain={() => undefined}
        />
      </LocaleProvider>,
    );
    const icon = screen
      .getByTestId("main-active-run")
      .querySelector("svg[data-icon='inline-start']");
    expect(icon).toBeTruthy();
    expect(icon?.getAttribute("class") ?? "").not.toContain("size-3.5");
  });

  it("renders ArtifactGridCard preview trigger as native button without Button ghost wrapper classes", () => {
    window.localStorage.setItem("muse.locale", "en");
    render(
      <LocaleProvider>
        <ArtifactGridCard
          artifact={SAMPLE_DOC}
          snippet="# Design Notes"
          onOpen={() => undefined}
          onDelete={() => undefined}
          deleting={false}
          selecting={false}
          selected={false}
          onToggleSelect={() => undefined}
        />
      </LocaleProvider>,
    );
    const trigger = screen.getByTestId("library-artifact-card-open");
    expect(trigger.tagName).toBe("BUTTON");
    expect(trigger.className).not.toContain("text-subheadline-medium");
    expect(trigger.className).not.toContain("hover:bg-fill-secondary");
  });

  it("renders ShellMobileHeader more button with IconButton SVG icon instead of literal '···' text", async () => {
    await page.viewport(390, 844);
    window.localStorage.setItem("muse.locale", "en");
    render(
      <LocaleProvider>
        <ShellMobileHeader
          isMobile
          menuOpen={false}
          onOpenSidebar={() => undefined}
          onToggleMenu={() => undefined}
          onCloseMenu={() => undefined}
          onOpenShortcuts={() => undefined}
          onOpenSettings={() => undefined}
        />
      </LocaleProvider>,
    );
    const moreBtn = screen.getByTestId("mobile-more-button");
    expect(moreBtn.textContent).not.toContain("···");
    expect(moreBtn.querySelector("svg")).toBeTruthy();
  });

  it("omits misplaced data-icon from icon-only LibraryToolbar refresh button", () => {
    window.localStorage.setItem("muse.locale", "en");
    render(
      <LocaleProvider>
        <LibraryToolbar
          selecting={false}
          onToggleSelect={() => undefined}
          sortMode="last-opened"
          onSortModeChange={() => undefined}
          createLabel="Create space"
          onCreate={() => undefined}
          onRefresh={() => undefined}
          refreshing={false}
        />
      </LocaleProvider>,
    );
    const refreshBtn = screen.getByTestId("library-refresh");
    expect(refreshBtn.querySelector("svg[data-icon]")).toBeNull();
  });
});

describe("Slice 5: Shared PolicyEffectSelect, DockedDiscussionLayout, ApprovalBatchBar & Unified UsageBudgetForm", () => {
  it("migrates all 5 policy selectors onto shared PolicyEffectSelect and deduplicates connector load-error retry", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const onBrowserOpen = vi.fn();
    window.addEventListener("muse-open-browser", onBrowserOpen);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.startsWith("/api/settings/browser")) {
          return new Response(
            JSON.stringify({
              permissions: {
                visit: "allow",
                form: "ask",
                download: "ask",
                upload: "ask",
                credentials: "ask",
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ browser: { availability: "ready", detail: null } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    const onPolicyPatch = vi.fn();
    const onGooglePerm = vi.fn();
    const onMcpPolicy = vi.fn();
    const onRetry = vi.fn();

    try {
      render(
        <LocaleProvider>
          <SentinelPolicyForm
            form={{
              name: "",
              effect: "ask",
              target: "",
              connector: "",
              action: "",
              host: "",
              method: "",
              path: "",
              enabled: true,
            }}
            editingId={null}
            busy={false}
            formRef={createRef<HTMLFormElement>()}
            onFormPatch={onPolicyPatch}
            onSubmit={(event) => event.preventDefault()}
            onResetForm={() => undefined}
          />
          <GooglePermissionsCard
            permissions={{
              gmail: { read: "allow", write: "ask" },
              calendar: { read: "allow", write: "deny" },
            }}
            busy={null}
            onPermissionChange={onGooglePerm}
          />
          <McpToolPolicyMatrix
            server={{
              id: "mcp-1",
              name: "GitHub",
              transport: "http",
              enabled: true,
              status: "connected",
              lastError: null,
              headerNames: [],
              envNames: [],
              tools: [
                {
                  id: "tool-1",
                  name: "list_issues",
                  agentToolName: "mcp__github__list_issues",
                  description: "List repository issues",
                  readOnly: true,
                  effect: "allow",
                  defaultEffect: "allow",
                  isOverride: false,
                  inputSchema: {},
                },
              ],
            } as never}
            busy={null}
            onPolicyChange={onMcpPolicy}
          />
          <PermissionsConnectorItemDetail
            target={{ kind: "google" }}
            connectorDefault="some"
            loading={false}
            loadError={false}
            mcpServer={null}
            googlePerms={null}
            search=""
            onSearchChange={() => undefined}
            busyKey={null}
            notice={null}
            onBack={() => undefined}
            onRetry={onRetry}
            onManageConnectors={() => undefined}
            onUpdateMcpTool={() => undefined}
            onUpdateAllMcpTools={() => undefined}
            onUpdateGoogleAccess={() => undefined}
          />
          <BrowserSettingsPanel />
        </LocaleProvider>,
      );

      // Expand MCP matrix to expose its PolicyEffectSelect
      fireEvent.click(screen.getByTestId("mcp-tool-matrix-toggle"));

      expect(screen.getByTestId("policy-effect-select").getAttribute("data-slot")).toBe(
        "policy-effect-select",
      );
      expect(
        screen.getByTestId("connector-permission-gmail-read").getAttribute("data-slot"),
      ).toBe("policy-effect-select");
      expect(screen.getByTestId("mcp-tool-policy").getAttribute("data-slot")).toBe(
        "policy-effect-select",
      );
      expect(
        (await screen.findByTestId("browser-permission-visit")).getAttribute("data-slot"),
      ).toBe("policy-effect-select");

      fireEvent.change(screen.getByTestId("policy-effect-select"), {
        target: { value: "deny" },
      });
      expect(onPolicyPatch).toHaveBeenCalledWith({ effect: "deny" });

      fireEvent.change(screen.getByTestId("connector-permission-gmail-read"), {
        target: { value: "deny" },
      });
      expect(onGooglePerm).toHaveBeenCalledWith("gmail", "read", "deny");

      fireEvent.click(screen.getByTestId("connector-detail-retry"));
      expect(onRetry).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId("settings-open-browser"));
      expect(onBrowserOpen).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("muse-open-browser", onBrowserOpen);
    }
  });

  it("migrates ArtifactDocumentStage onto DockedDiscussionLayout", async () => {
    window.localStorage.setItem("muse.locale", "en");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("# Roadmap\n\nShip v2.", { status: 200 })),
    );
    render(
      <LocaleProvider>
        <ArtifactDocumentStage artifact={SAMPLE_DOC} onBack={() => undefined} />
      </LocaleProvider>,
    );
    await waitFor(() =>
      expect(document.querySelector('[data-slot="docked-discussion-layout"]')).toBeTruthy(),
    );
  });

  it("unifies settings and usage UsageBudgetForm with shared fields and all testIds preserved", () => {
    window.localStorage.setItem("muse.locale", "en");
    const draft = {
      maxStepsPerRun: "25",
      maxCostPerRunUsd: "1.50",
      dailyBudgetUsd: "10",
      monthlyBudgetUsd: "100",
    };
    const onSave = vi.fn((e: { preventDefault(): void }) => e.preventDefault());
    const onRefresh = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <SettingsUsageBudgetForm
          draft={draft}
          saving={false}
          onDraftChange={() => undefined}
          onSaveBudgets={onSave}
        />
      </LocaleProvider>,
    );
    const settingsForm = screen.getByTestId("usage-budget-form");
    expect(settingsForm.getAttribute("data-variant")).toBe("compact");
    expect((screen.getByTestId("budget-max-steps") as HTMLInputElement).value).toBe("25");
    fireEvent.submit(settingsForm);
    expect(onSave).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <ViewUsageBudgetForm
          draft={draft}
          saving={false}
          onDraftChange={() => undefined}
          onSubmit={onSave}
          onRefresh={onRefresh}
        />
      </LocaleProvider>,
    );
    const viewForm = screen.getByTestId("usage-budget-form");
    expect(viewForm.getAttribute("data-variant")).toBe("card");
    expect((screen.getByTestId("budget-monthly") as HTMLInputElement).value).toBe("100");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("renders ApprovalBatchBar with pure props, hides on 0 count, and disables actions when busy", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onDenyAll = vi.fn();
    const onOpenConsole = vi.fn();

    const { rerender } = render(
      <LocaleProvider>
        <ApprovalBatchBar
          pendingCount={0}
          busy={false}
          summaryLabel="0 pending"
          onDenyAll={onDenyAll}
        />
      </LocaleProvider>,
    );
    expect(screen.queryByTestId("approval-batch-bar")).toBeNull();

    rerender(
      <LocaleProvider>
        <ApprovalBatchBar
          pendingCount={3}
          busy={false}
          summaryLabel="3 pending approvals"
          consoleLabel="Open Sentinel"
          denyAllLabel="Deny all"
          onOpenConsole={onOpenConsole}
          onDenyAll={onDenyAll}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("approval-batch-bar-count").textContent).toBe("3");
    expect(screen.getByTestId("approval-batch-bar-summary").textContent).toBe(
      "3 pending approvals",
    );
    fireEvent.click(screen.getByTestId("approval-batch-bar-open-console"));
    expect(onOpenConsole).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("approval-batch-bar-deny-all"));
    expect(onDenyAll).toHaveBeenCalledTimes(1);

    rerender(
      <LocaleProvider>
        <ApprovalBatchBar
          pendingCount={3}
          busy
          summaryLabel="3 pending approvals"
          consoleLabel="Open Sentinel"
          denyAllLabel="Deny all"
          onOpenConsole={onOpenConsole}
          onDenyAll={onDenyAll}
        />
      </LocaleProvider>,
    );
    const denyBtn = screen.getByTestId("approval-batch-bar-deny-all") as HTMLButtonElement;
    expect(denyBtn.disabled).toBe(true);
    expect(denyBtn.getAttribute("aria-busy")).toBe("true");
    expect(denyBtn.querySelector('svg[data-icon="inline-start"].animate-spin')).toBeTruthy();
  });

  it("supports includeAll, custom options, size, and disabled state in PolicyEffectSelect", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onChange = vi.fn();
    render(
      <LocaleProvider>
        <PolicyEffectSelect
          value="all"
          includeAll
          size="sm"
          variant="outline"
          ariaLabel="Filter by effect"
          testId="filter-effect-select"
          onChange={onChange}
        />
      </LocaleProvider>,
    );
    const select = screen.getByTestId("filter-effect-select") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual([
      "all",
      "allow",
      "ask",
      "deny",
    ]);
    expect(select.className).toContain("h-8");
    fireEvent.change(select, { target: { value: "ask" } });
    expect(onChange).toHaveBeenCalledWith("ask");
  });

  it("hides DockedDiscussionLayout main stage on mobile viewports when discussion is open", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const discussion = {
      open: true,
      targetTitle: "Q1 Roadmap",
      targetSummary: "Ship v2",
      messages: [],
      loading: false,
      sending: false,
      error: null,
      draft: "",
      onDraftChange: () => undefined,
      onSubmit: () => undefined,
      onClose: () => undefined,
      inputId: "test-dock-input",
      formTestId: "test-dock-form",
      messageTestId: "test-dock-msg",
    };

    render(
      <LocaleProvider>
        <DockedDiscussionLayout testId="dock-layout" discussion={discussion}>
          <div data-testid="dock-stage-body">Stage Body</div>
        </DockedDiscussionLayout>
      </LocaleProvider>,
    );

    const stage = screen.getByTestId("dock-stage-body").parentElement as HTMLElement;
    expect(stage.className).toContain("max-md:hidden");

    await page.viewport(1280, 900);
    await waitFor(() => expect(getComputedStyle(stage).display).not.toBe("none"));

    await page.viewport(390, 844);
    await waitFor(() => expect(getComputedStyle(stage).display).toBe("none"));
  });

  it("delegates Space share clipboard write and transient toast to ShellSpaceStage container", async () => {
    window.localStorage.setItem("muse.locale", "en");
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith("/content")) {
          return new Response("<html><body><h1>Board</h1></body></html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          });
        }
        return new Response(
          JSON.stringify({ artifactId: SAMPLE_SPACE.id, state: {}, updatedAt: null }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }),
    );

    render(
      <LocaleProvider>
        <ShellSpaceStage
          artifact={SAMPLE_SPACE}
          sideChatOpen={false}
          onToggleSideChat={() => undefined}
          onClose={() => undefined}
          onRenameSpace={async () => null}
          onChangeSpaceIcon={async () => null}
          onTogglePinSpace={async () => null}
          onDeleteSpace={async () => false}
        />
      </LocaleProvider>,
    );

    await screen.findByTestId("artifact-preview-html");
    fireEvent.click(screen.getByTestId("space-workspace-more"));
    fireEvent.click(await screen.findByTestId("space-menu-share"));

    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(
        expect.stringContaining(`/?space=${SAMPLE_SPACE.id}`),
      ),
    );
    await waitFor(() =>
      expect(screen.getByTestId("space-workspace-toast").textContent).toBe("Link copied"),
    );
  });
});

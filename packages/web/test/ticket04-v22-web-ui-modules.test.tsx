import { createRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PolicyDto, ThreadDto, WebsiteCredentialDto } from "@muse/shared";
import {
  RoutineEditForm,
  RoutineFormCard,
  type RoutineDraftProps,
} from "../src/components/routines/routine-form-card";
import { SentinelPoliciesPanel } from "../src/components/sentinel/sentinel-policies-panel";
import {
  SecureCredentialStorage,
  type WebsiteCredentialFormValues,
} from "../src/components/settings/secure-credential-storage";
import type { PolicyFormState } from "../src/hooks/use-sentinel";
import { MarkdownContent } from "../src/components/ui/markdown-content";
import { renderInline } from "../src/components/ui/markdown/inline";
import {
  parseAutolinkAt,
  parseBareUrlAt,
  parseEmphasisAt,
  parseInlineCodeAt,
  parseLinkAt,
  parsePairedDelimiterAt,
} from "../src/components/ui/markdown/inline-parse";
import { LocaleProvider, useI18n } from "../src/lib/i18n";

const SAMPLE_THREADS: ThreadDto[] = [
  {
    id: "main",
    kind: "main",
    title: "Main Chat",
    pinned: true,
    titleManuallySet: false,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
  },
  {
    id: "side-1",
    kind: "side",
    title: "Digest Side Chat",
    pinned: false,
    titleManuallySet: true,
    archived: false,
    lastReadAt: null,
    unreadCount: 0,
    createdAt: "2026-12-28T01:00:00.000Z",
    updatedAt: "2026-12-28T01:00:00.000Z",
  },
];

function LocaleSwitchButton({ target }: { target: "zh-CN" | "en" }) {
  const { setLocale } = useI18n();
  return (
    <button
      type="button"
      data-testid={`switch-locale-${target}`}
      onClick={() => setLocale(target)}
    >
      {target}
    </button>
  );
}

function makeRoutineDraft(
  overrides: Partial<RoutineDraftProps> = {},
): RoutineDraftProps {
  return {
    ownerTimezone: "Asia/Shanghai",
    threadOptions: SAMPLE_THREADS,
    name: "Morning brief",
    onNameChange: vi.fn(),
    scheduleType: "cron",
    onScheduleTypeChange: vi.fn(),
    cronExpression: "0 8 * * *",
    onCronExpressionChange: vi.fn(),
    runAt: "2026-12-30T08:00",
    onRunAtChange: vi.fn(),
    timezone: "",
    onTimezoneChange: vi.fn(),
    instruction: "Summarize today's updates.",
    onInstructionChange: vi.fn(),
    threadId: "main",
    onThreadIdChange: vi.fn(),
    failureThreshold: "3",
    onFailureThresholdChange: vi.fn(),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("Ticket 04 v22 RoutineFormCard and RoutineEditForm", () => {
  it("renders GLOSSARY-compliant Routine cadence label in en and zh-CN without Cron label leakage", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onScheduleTypeChange = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <LocaleSwitchButton target="zh-CN" />
        <RoutineFormCard
          {...makeRoutineDraft({ onScheduleTypeChange })}
          busy={null}
          onSubmit={(event) => event.preventDefault()}
        />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("routine-form");
    const cadenceLabel = form.querySelector('label[for="routine-cron-input"]');
    expect(cadenceLabel?.textContent).toBe("Routine cadence");
    expect(cadenceLabel?.textContent).not.toContain("Cron");
    expect(screen.getByTestId("routine-cron-input")).toBeTruthy();

    fireEvent.click(screen.getByTestId("switch-locale-zh-CN"));
    expect(cadenceLabel?.textContent).toBe("常规任务频率");
    expect(cadenceLabel?.textContent).not.toContain("Cron");

    fireEvent.click(screen.getByTestId("routine-type-once"));
    expect(onScheduleTypeChange).toHaveBeenCalledWith("once");

    rerender(
      <LocaleProvider>
        <LocaleSwitchButton target="zh-CN" />
        <RoutineFormCard
          {...makeRoutineDraft({ scheduleType: "once" })}
          busy={null}
          onSubmit={(event) => event.preventDefault()}
        />
      </LocaleProvider>,
    );
    expect(screen.getByTestId("routine-run-at-input")).toBeTruthy();
    expect(screen.getByTestId("routine-submit").textContent).toContain("创建提醒");
  });

  it("shows aria-busy and Spinner on create and edit busy states and dispatches callbacks", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    const { unmount } = render(
      <LocaleProvider>
        <RoutineFormCard
          {...makeRoutineDraft()}
          busy="create"
          onSubmit={onSubmit}
        />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("routine-form");
    const submit = screen.getByTestId("routine-submit") as HTMLButtonElement;
    expect(form.getAttribute("aria-busy")).toBe("true");
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.disabled).toBe(true);
    expect(submit.querySelector("svg.animate-spin")).toBeTruthy();

    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    unmount();

    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(
      <LocaleProvider>
        <RoutineEditForm
          {...makeRoutineDraft()}
          busy={true}
          onSave={onSave}
          onCancel={onCancel}
        />
      </LocaleProvider>,
    );

    const editLabel = document.querySelector(
      'label[for="routine-edit-cron-input"]',
    );
    expect(editLabel?.textContent).toBe("Routine cadence");
    const saveButton = screen.getByTestId(
      "routine-edit-save",
    ) as HTMLButtonElement;
    const cancelButton = screen.getByTestId(
      "routine-edit-cancel",
    ) as HTMLButtonElement;
    expect(saveButton.getAttribute("aria-busy")).toBe("true");
    expect(saveButton.disabled).toBe(true);
    expect(saveButton.querySelector("svg.animate-spin")).toBeTruthy();
    expect(cancelButton.disabled).toBe(true);
  });

  it("invokes onSave and onCancel on idle RoutineEditForm", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onSave = vi.fn();
    const onCancel = vi.fn();
    render(
      <LocaleProvider>
        <RoutineEditForm
          {...makeRoutineDraft()}
          busy={false}
          onSave={onSave}
          onCancel={onCancel}
        />
      </LocaleProvider>,
    );

    fireEvent.click(screen.getByTestId("routine-edit-save"));
    fireEvent.click(screen.getByTestId("routine-edit-cancel"));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("Ticket 04 v22 Markdown inline-parse and renderInline", () => {
  it("parses nested links, escaped brackets, nested parens, angle targets, titled links, and images", () => {
    expect(parseLinkAt("[a [b] c](https://example.com/x)", 0)).toEqual({
      label: "a [b] c",
      url: "https://example.com/x",
      isImage: false,
      end: 32,
    });
    expect(parseLinkAt("[a \\] b](https://example.com/esc)", 0)).toEqual({
      label: "a \\] b",
      url: "https://example.com/esc",
      isImage: false,
      end: 33,
    });
    expect(
      parseLinkAt("[Wiki](https://en.wikipedia.org/wiki/Foo_(bar))", 0),
    ).toEqual({
      label: "Wiki",
      url: "https://en.wikipedia.org/wiki/Foo_(bar)",
      isImage: false,
      end: 47,
    });
    expect(parseLinkAt("[Space](<https://example.com/a b>)", 0)).toEqual({
      label: "Space",
      url: "https://example.com/a b",
      isImage: false,
      end: 34,
    });
    expect(parseLinkAt('[Titled](https://example.com/t "Hello")', 0)).toEqual({
      label: "Titled",
      url: "https://example.com/t",
      isImage: false,
      end: 39,
    });
    expect(parseLinkAt("![Alt](https://example.com/pic.png)", 0)).toEqual({
      label: "Alt",
      url: "https://example.com/pic.png",
      isImage: true,
      end: 35,
    });
    expect(parseLinkAt("[unclosed](https://example.com", 0)).toBeNull();
  });

  it("parses inline code spans, paired delimiters, emphasis boundaries, autolinks, and bare URLs", () => {
    expect(parseInlineCodeAt("`` `code` `` rest", 0)).toEqual({
      closed: true,
      content: "`code`",
      end: 12,
    });
    expect(parseInlineCodeAt("``unclosed", 0)).toEqual({
      closed: false,
      raw: "``",
      end: 2,
    });
    expect(parseAutolinkAt("<https://example.com/auto>!", 0)).toEqual({
      url: "https://example.com/auto",
      end: 26,
    });
    expect(parseAutolinkAt("<mailto:owner@example.com>", 0)).toEqual({
      url: "mailto:owner@example.com",
      end: 26,
    });
    expect(parsePairedDelimiterAt("**bold** tail", 0, "**")).toEqual({
      content: "bold",
      end: 8,
    });
    expect(parseEmphasisAt("*em* tail", 0)).toEqual({
      content: "em",
      end: 4,
    });
    expect(parseEmphasisAt("foo_bar_baz", 3)).toBeNull();
    expect(parseEmphasisAt("_line\n\nbreak_", 0)).toBeNull();
    expect(parseBareUrlAt("https://example.com/doc。 next", 0)).toEqual({
      rawUrl: "https://example.com/doc",
      end: 23,
    });
    expect(parseBareUrlAt("https://example.com/a), next", 0)).toEqual({
      rawUrl: "https://example.com/a",
      end: 21,
    });
  });

  it("renders safe inline markdown and degrades unsafe link and image schemes", () => {
    const safeNodes = renderInline(
      "Visit [Docs](https://example.com/docs) <http://example.com/h> mailto? <mailto:owner@example.com> https://example.com/bare, **bold** *em* ~~gone~~ `code` \\*lit\\* ![Pic](https://example.com/p.png)",
      "t",
    );
    const { unmount } = render(<p data-testid="inline-safe">{safeNodes}</p>);
    const safeLinks = screen.getAllByTestId("markdown-link");
    expect(safeLinks.map((node) => node.getAttribute("href"))).toEqual([
      "https://example.com/docs",
      "http://example.com/h",
      "mailto:owner@example.com",
      "https://example.com/bare",
    ]);
    expect(screen.getByTestId("markdown-image").getAttribute("src")).toBe(
      "https://example.com/p.png",
    );
    const p = screen.getByTestId("inline-safe");
    expect(p.querySelector("strong")?.textContent).toBe("bold");
    expect(p.querySelector("em")?.textContent).toBe("em");
    expect(p.querySelector("del")?.textContent).toBe("gone");
    expect(p.querySelector("code")?.textContent).toBe("code");
    expect(p.textContent).toContain("*lit*");
    unmount();

    const { container } = render(
      <MarkdownContent
        content={[
          "[BadJS](javascript:alert(1))",
          "[BadData](data:text/html,hi)",
          "[BadCtrl](ht\ttp://evil.com)",
          "![BadMail](mailto:a@b.com)",
          "![BadJSImg](javascript:alert(1))",
          "![BadDataImg](data:image/svg+xml,<svg/>)",
        ].join(" ")}
      />,
    );
    expect(
      screen.getAllByTestId("markdown-unsafe-link").map((n) => n.textContent),
    ).toEqual(["BadJS", "BadData", "BadCtrl"]);
    expect(
      screen.getAllByTestId("markdown-unsafe-image").map((n) => n.textContent),
    ).toEqual(["BadMail", "BadJSImg", "BadDataImg"]);
    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });
});

const SAMPLE_POLICIES: PolicyDto[] = [
  {
    id: "p1",
    name: "Ask before POST",
    effect: "ask",
    target: "sandbox",
    connector: null,
    action: null,
    host: "example.com",
    method: "POST",
    path: "/submit",
    description: null,
    enabled: true,
    priority: 1,
    createdAt: "2026-12-28T00:00:00.000Z",
    updatedAt: "2026-12-28T00:00:00.000Z",
  },
  {
    id: "p2",
    name: "Deny secret upload",
    effect: "deny",
    target: "sandbox",
    connector: null,
    action: null,
    host: "evil.example",
    method: "POST",
    path: null,
    description: null,
    enabled: false,
    priority: 2,
    createdAt: "2026-12-28T01:00:00.000Z",
    updatedAt: "2026-12-28T01:00:00.000Z",
  },
];

function makePolicyForm(
  overrides: Partial<PolicyFormState> = {},
): PolicyFormState {
  return {
    name: "",
    effect: "ask",
    target: "",
    connector: "",
    action: "",
    host: "",
    method: "",
    path: "",
    description: "",
    enabled: true,
    ...overrides,
  };
}

describe("Ticket 04 v22 SentinelPoliciesPanel", () => {
  it("renders policy form fields, busy aria-busy Spinner, edit/cancel flow, and Policy copy", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onFormPatch = vi.fn();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    const onResetForm = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <SentinelPoliciesPanel
          policies={SAMPLE_POLICIES}
          loading={false}
          form={makePolicyForm({ name: "Draft policy", host: "api.example.com" })}
          editingId={null}
          busy={true}
          formRef={createRef<HTMLFormElement>()}
          onFormPatch={onFormPatch}
          onSubmit={onSubmit}
          onResetForm={onResetForm}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onMove={vi.fn()}
          onToggleEnabled={vi.fn()}
        />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("sentinel-policy-form");
    const submit = screen.getByTestId("policy-submit") as HTMLButtonElement;
    expect(form.getAttribute("aria-busy")).toBe("true");
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.disabled).toBe(true);
    expect(submit.querySelector("svg.animate-spin")).toBeTruthy();
    expect(screen.getByTestId("policy-name-input")).toBeTruthy();
    expect(screen.getByTestId("policy-effect-select")).toBeTruthy();
    expect(screen.getByTestId("policy-target-input")).toBeTruthy();
    expect(screen.getByTestId("policy-connector-input")).toBeTruthy();
    expect(screen.getByTestId("policy-action-input")).toBeTruthy();
    expect(screen.getByTestId("policy-host-input")).toBeTruthy();
    expect(screen.getByTestId("policy-method-input")).toBeTruthy();
    expect(screen.getByTestId("policy-path-input")).toBeTruthy();
    expect(screen.getByTestId("policy-enabled-checkbox")).toBeTruthy();
    expect(form.textContent).not.toMatch(/\bRule\b/);

    rerender(
      <LocaleProvider>
        <SentinelPoliciesPanel
          policies={SAMPLE_POLICIES}
          loading={false}
          form={makePolicyForm({ name: "Ask before POST" })}
          editingId="p1"
          busy={false}
          formRef={createRef<HTMLFormElement>()}
          onFormPatch={onFormPatch}
          onSubmit={onSubmit}
          onResetForm={onResetForm}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onMove={vi.fn()}
          onToggleEnabled={vi.fn()}
        />
      </LocaleProvider>,
    );

    expect(screen.getByText("Edit policy")).toBeTruthy();
    expect(screen.getByTestId("policy-submit").textContent).toContain(
      "Update policy",
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onResetForm).toHaveBeenCalledTimes(1);
    fireEvent.submit(screen.getByTestId("sentinel-policy-form"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("renders policy cards, edge move button disables, actions, loading, and empty state", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const onMove = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onToggleEnabled = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <SentinelPoliciesPanel
          policies={SAMPLE_POLICIES}
          loading={false}
          form={makePolicyForm()}
          editingId={null}
          busy={false}
          formRef={createRef<HTMLFormElement>()}
          onFormPatch={vi.fn()}
          onSubmit={(event) => event.preventDefault()}
          onResetForm={vi.fn()}
          onEdit={onEdit}
          onDelete={onDelete}
          onMove={onMove}
          onToggleEnabled={onToggleEnabled}
        />
      </LocaleProvider>,
    );

    const cards = screen.getAllByTestId("policy-card");
    expect(cards).toHaveLength(2);
    expect(cards[0]!.getAttribute("data-policy-id")).toBe("p1");
    expect(cards[0]!.getAttribute("data-effect")).toBe("ask");
    expect(cards[1]!.getAttribute("data-policy-id")).toBe("p2");
    expect(cards[1]!.getAttribute("data-effect")).toBe("deny");

    const moveUps = screen.getAllByTestId("policy-move-up") as HTMLButtonElement[];
    const moveDowns = screen.getAllByTestId("policy-move-down") as HTMLButtonElement[];
    expect(moveUps[0]!.disabled).toBe(true);
    expect(moveDowns[0]!.disabled).toBe(false);
    expect(moveUps[1]!.disabled).toBe(false);
    expect(moveDowns[1]!.disabled).toBe(true);

    fireEvent.click(moveDowns[0]!);
    fireEvent.click(moveUps[1]!);
    fireEvent.click(screen.getAllByTestId("policy-edit")[0]!);
    fireEvent.click(screen.getAllByTestId("policy-delete")[1]!);
    fireEvent.click(screen.getAllByTestId("policy-toggle-enabled")[0]!);

    expect(onMove).toHaveBeenNthCalledWith(1, 0, 1);
    expect(onMove).toHaveBeenNthCalledWith(2, 1, -1);
    expect(onEdit).toHaveBeenCalledWith(SAMPLE_POLICIES[0]);
    expect(onDelete).toHaveBeenCalledWith(SAMPLE_POLICIES[1]);
    expect(onToggleEnabled).toHaveBeenCalledWith(SAMPLE_POLICIES[0]);

    expect(screen.getByText("策略")).toBeTruthy();
    expect(screen.getByTestId("policy-list").textContent).not.toContain("规则");

    rerender(
      <LocaleProvider>
        <SentinelPoliciesPanel
          policies={[]}
          loading={true}
          form={makePolicyForm()}
          editingId={null}
          busy={false}
          formRef={createRef<HTMLFormElement>()}
          onFormPatch={vi.fn()}
          onSubmit={(event) => event.preventDefault()}
          onResetForm={vi.fn()}
          onEdit={onEdit}
          onDelete={onDelete}
          onMove={onMove}
          onToggleEnabled={onToggleEnabled}
        />
      </LocaleProvider>,
    );
    expect(screen.getByText("正在加载策略…")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <SentinelPoliciesPanel
          policies={[]}
          loading={false}
          form={makePolicyForm()}
          editingId={null}
          busy={false}
          formRef={createRef<HTMLFormElement>()}
          onFormPatch={vi.fn()}
          onSubmit={(event) => event.preventDefault()}
          onResetForm={vi.fn()}
          onEdit={onEdit}
          onDelete={onDelete}
          onMove={onMove}
          onToggleEnabled={onToggleEnabled}
        />
      </LocaleProvider>,
    );
    expect(screen.queryAllByTestId("policy-card")).toHaveLength(0);
    expect(screen.getByTestId("policy-list").textContent).toContain("暂无显式策略");
  });
});

const SAMPLE_CREDENTIAL: WebsiteCredentialDto = {
  id: "cred-1",
  url: "https://portal.example.com",
  host: "portal.example.com",
  name: "Portal Login",
  username: "owner@example.com",
  createdAt: "2026-12-28T00:00:00.000Z",
  updatedAt: "2026-12-28T00:00:00.000Z",
};

const EMPTY_CREDENTIAL_FORM: WebsiteCredentialFormValues = {
  url: "",
  name: "",
  username: "",
  password: "",
};

describe("Ticket 04 v22 SecureCredentialStorage", () => {
  it("renders create/edit form states, busy Spinner, password toggle, single-translated notice, and callbacks", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const onFieldChange = vi.fn();
    const onToggleShowFormPassword = vi.fn();
    const onSubmit = vi.fn((event: { preventDefault: () => void }) =>
      event.preventDefault(),
    );
    const onCancelEdit = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <SecureCredentialStorage
          credentials={[SAMPLE_CREDENTIAL]}
          loading={false}
          form={EMPTY_CREDENTIAL_FORM}
          editingId={null}
          showFormPassword={false}
          busy={false}
          revealingId={null}
          revealed={{}}
          notice={{ kind: "ok", text: "Save" }}
          onFieldChange={onFieldChange}
          onToggleShowFormPassword={onToggleShowFormPassword}
          onSubmit={onSubmit}
          onCancelEdit={onCancelEdit}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onToggleReveal={vi.fn()}
        />
      </LocaleProvider>,
    );

    const form = screen.getByTestId("website-credential-form");
    expect(form.getAttribute("data-editing")).toBe("false");
    expect(screen.getByTestId("website-credential-submit").textContent).toBe(
      "添加",
    );
    expect(screen.getByTestId("website-credential-notice").textContent).toBe(
      "Save",
    );
    expect(
      screen
        .getByTestId("website-credential-list")
        .querySelector("svg")
        ?.getAttribute("aria-hidden"),
    ).toBe("true");
    expect(
      screen
        .getByTestId("website-credential-row")
        .querySelector("svg")
        ?.getAttribute("aria-hidden"),
    ).toBe("true");

    fireEvent.change(screen.getByTestId("website-credential-name"), {
      target: { value: "My Site" },
    });
    expect(onFieldChange).toHaveBeenCalledWith("name", "My Site");
    fireEvent.click(screen.getByTestId("website-credential-password-toggle"));
    expect(onToggleShowFormPassword).toHaveBeenCalledTimes(1);
    fireEvent.submit(form);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("website-credential-cancel"));
    expect(onCancelEdit).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("secure-credential-back")).toBeNull();
    expect(screen.queryByTestId("secure-credential-close")).toBeNull();
    fireEvent.click(screen.getByTestId("secure-credential-add"));
    expect(document.activeElement).toBe(
      screen.getByTestId("website-credential-url"),
    );

    rerender(
      <LocaleProvider>
        <SecureCredentialStorage
          credentials={[SAMPLE_CREDENTIAL]}
          loading={false}
          form={{
            url: SAMPLE_CREDENTIAL.url,
            name: SAMPLE_CREDENTIAL.name,
            username: SAMPLE_CREDENTIAL.username,
            password: "",
          }}
          editingId={SAMPLE_CREDENTIAL.id}
          showFormPassword={true}
          busy={true}
          revealingId={null}
          revealed={{}}
          notice={null}
          onFieldChange={onFieldChange}
          onToggleShowFormPassword={onToggleShowFormPassword}
          onSubmit={onSubmit}
          onCancelEdit={onCancelEdit}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onToggleReveal={vi.fn()}
        />
      </LocaleProvider>,
    );

    const editForm = screen.getByTestId("website-credential-form");
    const submit = screen.getByTestId(
      "website-credential-submit",
    ) as HTMLButtonElement;
    expect(editForm.getAttribute("data-editing")).toBe("true");
    expect(editForm.getAttribute("aria-busy")).toBe("true");
    expect(submit.getAttribute("aria-busy")).toBe("true");
    expect(submit.disabled).toBe(true);
    expect(submit.querySelector("svg.animate-spin")).toBeTruthy();
    expect(submit.textContent).toContain("保存");
    expect(
      (
        screen.getByTestId(
          "website-credential-password",
        ) as HTMLInputElement
      ).getAttribute("placeholder"),
    ).toBe("留空则保留已保存的密码");
  });

  it("renders credential rows with reveal, optional copy, edit, delete, loading, and empty states", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onToggleReveal = vi.fn();
    const onCopyPassword = vi.fn();
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const { rerender } = render(
      <LocaleProvider>
        <SecureCredentialStorage
          credentials={[SAMPLE_CREDENTIAL]}
          loading={false}
          form={EMPTY_CREDENTIAL_FORM}
          editingId={null}
          showFormPassword={false}
          busy={false}
          revealingId={null}
          copyingId={SAMPLE_CREDENTIAL.id}
          revealed={{ [SAMPLE_CREDENTIAL.id]: "s3cr3t-pw" }}
          notice={null}
          onFieldChange={vi.fn()}
          onToggleShowFormPassword={vi.fn()}
          onSubmit={(event) => event.preventDefault()}
          onCancelEdit={vi.fn()}
          onEdit={onEdit}
          onDelete={onDelete}
          onToggleReveal={onToggleReveal}
          onCopyPassword={onCopyPassword}
        />
      </LocaleProvider>,
    );

    expect(
      screen.getByTestId("website-credential-revealed-password").textContent,
    ).toBe("s3cr3t-pw");
    const copyBtn = screen.getByTestId(
      "website-credential-copy",
    ) as HTMLButtonElement;
    expect(copyBtn.disabled).toBe(true);
    expect(copyBtn.getAttribute("aria-busy")).toBe("true");

    fireEvent.click(screen.getByTestId("website-credential-reveal"));
    fireEvent.click(screen.getByTestId("website-credential-edit"));
    fireEvent.click(screen.getByTestId("website-credential-delete"));
    expect(onToggleReveal).toHaveBeenCalledWith(SAMPLE_CREDENTIAL);
    expect(onEdit).toHaveBeenCalledWith(SAMPLE_CREDENTIAL);
    expect(onDelete).toHaveBeenCalledWith(SAMPLE_CREDENTIAL);

    rerender(
      <LocaleProvider>
        <SecureCredentialStorage
          credentials={[SAMPLE_CREDENTIAL]}
          loading={false}
          form={EMPTY_CREDENTIAL_FORM}
          editingId={null}
          showFormPassword={false}
          busy={false}
          revealingId={null}
          copyingId={null}
          revealed={{}}
          notice={null}
          onFieldChange={vi.fn()}
          onToggleShowFormPassword={vi.fn()}
          onSubmit={(event) => event.preventDefault()}
          onCancelEdit={vi.fn()}
          onEdit={onEdit}
          onDelete={onDelete}
          onToggleReveal={onToggleReveal}
          onCopyPassword={onCopyPassword}
        />
      </LocaleProvider>,
    );
    fireEvent.click(screen.getByTestId("website-credential-copy"));
    expect(onCopyPassword).toHaveBeenCalledWith(SAMPLE_CREDENTIAL);

    rerender(
      <LocaleProvider>
        <SecureCredentialStorage
          credentials={[]}
          loading={true}
          form={EMPTY_CREDENTIAL_FORM}
          editingId={null}
          showFormPassword={false}
          busy={false}
          revealingId={null}
          revealed={{}}
          notice={null}
          onFieldChange={vi.fn()}
          onToggleShowFormPassword={vi.fn()}
          onSubmit={(event) => event.preventDefault()}
          onCancelEdit={vi.fn()}
          onEdit={onEdit}
          onDelete={onDelete}
          onToggleReveal={onToggleReveal}
        />
      </LocaleProvider>,
    );
    expect(screen.getByText("Loading…")).toBeTruthy();

    rerender(
      <LocaleProvider>
        <SecureCredentialStorage
          credentials={[]}
          loading={false}
          form={EMPTY_CREDENTIAL_FORM}
          editingId={null}
          showFormPassword={false}
          busy={false}
          revealingId={null}
          revealed={{}}
          notice={null}
          onFieldChange={vi.fn()}
          onToggleShowFormPassword={vi.fn()}
          onSubmit={(event) => event.preventDefault()}
          onCancelEdit={vi.fn()}
          onEdit={onEdit}
          onDelete={onDelete}
          onToggleReveal={onToggleReveal}
        />
      </LocaleProvider>,
    );
    expect(screen.getByText("No saved website credentials yet.")).toBeTruthy();
    expect(screen.queryByTestId("website-credential-copy")).toBeNull();
  });

  it("sets aria-busy on website-credential-reveal while revealing and parses long plain text linearly in renderInline", () => {
    render(
      <LocaleProvider>
        <SecureCredentialStorage
          credentials={[SAMPLE_CREDENTIAL]}
          loading={false}
          form={EMPTY_CREDENTIAL_FORM}
          editingId={null}
          showFormPassword={false}
          busy={false}
          revealingId={SAMPLE_CREDENTIAL.id}
          copyingId={null}
          revealed={{}}
          notice={null}
          onFieldChange={vi.fn()}
          onToggleShowFormPassword={vi.fn()}
          onSubmit={(event) => event.preventDefault()}
          onCancelEdit={vi.fn()}
          onEdit={vi.fn()}
          onDelete={vi.fn()}
          onToggleReveal={vi.fn()}
        />
      </LocaleProvider>,
    );
    const revealBtn = screen.getByTestId("website-credential-reveal");
    expect(revealBtn.getAttribute("aria-busy")).toBe("true");
    expect(revealBtn.hasAttribute("disabled")).toBe(true);

    const longText = `${"plain word ".repeat(2000)}[safe](https://example.com/ok) https://example.com/bare`;
    const rendered = render(
      <div>{renderInline(longText, "long-perf")}</div>,
    );
    const links = rendered.getAllByTestId("markdown-link");
    expect(links).toHaveLength(2);
    expect(links[0]?.getAttribute("href")).toBe("https://example.com/ok");
    expect(links[1]?.getAttribute("href")).toBe("https://example.com/bare");
  });
});

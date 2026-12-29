import { useRef, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  PolicyDto,
  RoutineScheduleType,
  ThreadDto,
  WebsiteCredentialDto,
} from "@muse/shared";
import {
  RoutineEditForm,
  RoutineFormCard,
} from "../src/components/routines/routine-form-card";
import { SentinelPoliciesPanel } from "../src/components/sentinel/sentinel-policies-panel";
import {
  SecureCredentialStorage,
  type WebsiteCredentialFormValues,
} from "../src/components/settings/secure-credential-storage";
import { MarkdownContent } from "../src/components/ui/markdown-content";
import type { PolicyFormState } from "../src/hooks/use-sentinel";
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
];

const EMPTY_POLICY_FORM: PolicyFormState = {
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
};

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

function RoutineHarness({
  createBusy = null,
  editBusy = false,
  onSubmit = vi.fn(),
  onSave = vi.fn(),
  onCancel = vi.fn(),
}: {
  createBusy?: string | null;
  editBusy?: boolean;
  onSubmit?: () => void;
  onSave?: () => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState("Morning brief");
  const [scheduleType, setScheduleType] = useState<RoutineScheduleType>("cron");
  const [cronExpression, setCronExpression] = useState("0 8 * * *");
  const [runAt, setRunAt] = useState("2026-12-30T08:00");
  const [timezone, setTimezone] = useState("");
  const [instruction, setInstruction] = useState("Summarize daily updates.");
  const [threadId, setThreadId] = useState("main");
  const [failureThreshold, setFailureThreshold] = useState("3");

  return (
    <LocaleProvider>
      <LocaleSwitchButton target="zh-CN" />
      <LocaleSwitchButton target="en" />
      <RoutineFormCard
        ownerTimezone="Asia/Shanghai"
        threadOptions={SAMPLE_THREADS}
        name={name}
        onNameChange={setName}
        scheduleType={scheduleType}
        onScheduleTypeChange={setScheduleType}
        cronExpression={cronExpression}
        onCronExpressionChange={setCronExpression}
        runAt={runAt}
        onRunAtChange={setRunAt}
        timezone={timezone}
        onTimezoneChange={setTimezone}
        instruction={instruction}
        onInstructionChange={setInstruction}
        threadId={threadId}
        onThreadIdChange={setThreadId}
        failureThreshold={failureThreshold}
        onFailureThresholdChange={setFailureThreshold}
        busy={createBusy}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      />
      <RoutineEditForm
        ownerTimezone="Asia/Shanghai"
        threadOptions={SAMPLE_THREADS}
        name={name}
        onNameChange={setName}
        scheduleType={scheduleType}
        onScheduleTypeChange={setScheduleType}
        cronExpression={cronExpression}
        onCronExpressionChange={setCronExpression}
        runAt={runAt}
        onRunAtChange={setRunAt}
        timezone={timezone}
        onTimezoneChange={setTimezone}
        instruction={instruction}
        onInstructionChange={setInstruction}
        threadId={threadId}
        onThreadIdChange={setThreadId}
        failureThreshold={failureThreshold}
        onFailureThresholdChange={setFailureThreshold}
        busy={editBusy}
        onSave={onSave}
        onCancel={onCancel}
      />
    </LocaleProvider>
  );
}

function SentinelPolicyHarness({ busy = false }: { busy?: boolean }) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [policies, setPolicies] = useState<PolicyDto[]>([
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
      enabled: true,
      priority: 2,
      createdAt: "2026-12-28T01:00:00.000Z",
      updatedAt: "2026-12-28T01:00:00.000Z",
    },
  ]);
  const [form, setForm] = useState<PolicyFormState>(EMPTY_POLICY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);

  return (
    <LocaleProvider>
      <SentinelPoliciesPanel
        policies={policies}
        loading={false}
        form={form}
        editingId={editingId}
        busy={busy}
        formRef={formRef}
        onFormPatch={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        onSubmit={(event) => {
          event.preventDefault();
          if (editingId) {
            setPolicies((prev) =>
              prev.map((item) =>
                item.id === editingId
                  ? {
                      ...item,
                      name: form.name,
                      host: form.host || null,
                      enabled: form.enabled,
                    }
                  : item,
              ),
            );
            setEditingId(null);
            setForm(EMPTY_POLICY_FORM);
            return;
          }
          const created: PolicyDto = {
            id: `p${policies.length + 1}`,
            name: form.name,
            effect: form.effect,
            target: form.target || null,
            connector: form.connector || null,
            action: form.action || null,
            host: form.host || null,
            method: form.method || null,
            path: form.path || null,
            description: form.description || null,
            enabled: form.enabled,
            priority: policies.length + 1,
            createdAt: "2026-12-28T02:00:00.000Z",
            updatedAt: "2026-12-28T02:00:00.000Z",
          };
          setPolicies((prev) => [...prev, created]);
          setForm(EMPTY_POLICY_FORM);
        }}
        onResetForm={() => {
          setEditingId(null);
          setForm(EMPTY_POLICY_FORM);
        }}
        onEdit={(policy) => {
          setEditingId(policy.id);
          setForm({
            name: policy.name,
            effect: policy.effect,
            target: policy.target ?? "",
            connector: policy.connector ?? "",
            action: policy.action ?? "",
            host: policy.host ?? "",
            method: policy.method ?? "",
            path: policy.path ?? "",
            description: policy.description ?? "",
            enabled: policy.enabled,
          });
        }}
        onDelete={(policy) =>
          setPolicies((prev) => prev.filter((item) => item.id !== policy.id))
        }
        onMove={(index, direction) => {
          setPolicies((prev) => {
            const next = [...prev];
            const target = index + direction;
            const currentItem = next[index];
            const swapItem = next[target];
            if (!currentItem || !swapItem) return prev;
            next[index] = swapItem;
            next[target] = currentItem;
            return next;
          });
        }}
        onToggleEnabled={(policy) =>
          setPolicies((prev) =>
            prev.map((item) =>
              item.id === policy.id
                ? { ...item, enabled: !item.enabled }
                : item,
            ),
          )
        }
      />
    </LocaleProvider>
  );
}

function CredentialHarness({
  busy = false,
  onCopy = vi.fn(),
}: {
  busy?: boolean;
  onCopy?: (credential: WebsiteCredentialDto) => void;
}) {
  const [credentials, setCredentials] = useState<WebsiteCredentialDto[]>([
    {
      id: "cred-1",
      url: "https://portal.example.com",
      host: "portal.example.com",
      name: "Portal Login",
      username: "owner@example.com",
      createdAt: "2026-12-28T00:00:00.000Z",
      updatedAt: "2026-12-28T00:00:00.000Z",
    },
  ]);
  const [form, setForm] = useState<WebsiteCredentialFormValues>({
    url: "",
    name: "",
    username: "",
    password: "",
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [revealed, setRevealed] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<{
    kind: "ok" | "error";
    text: string;
  } | null>({ kind: "ok", text: "Save" });

  return (
    <LocaleProvider>
      <SecureCredentialStorage
        credentials={credentials}
        loading={false}
        form={form}
        editingId={editingId}
        showFormPassword={showFormPassword}
        busy={busy}
        revealingId={null}
        revealed={revealed}
        notice={notice}
        onFieldChange={(field, value) =>
          setForm((prev) => ({ ...prev, [field]: value }))
        }
        onToggleShowFormPassword={() => setShowFormPassword((prev) => !prev)}
        onSubmit={(event) => {
          event.preventDefault();
          if (editingId) {
            setCredentials((prev) =>
              prev.map((item) =>
                item.id === editingId
                  ? { ...item, name: form.name, username: form.username }
                  : item,
              ),
            );
            setEditingId(null);
            setNotice({ kind: "ok", text: "Updated" });
          } else {
            setCredentials((prev) => [
              ...prev,
              {
                id: "cred-2",
                url: form.url,
                host: "app.example.com",
                name: form.name,
                username: form.username,
                createdAt: "2026-12-28T01:00:00.000Z",
                updatedAt: "2026-12-28T01:00:00.000Z",
              },
            ]);
            setNotice({ kind: "ok", text: "Created" });
          }
          setForm({ url: "", name: "", username: "", password: "" });
        }}
        onCancelEdit={() => {
          setEditingId(null);
          setForm({ url: "", name: "", username: "", password: "" });
        }}
        onEdit={(credential) => {
          setEditingId(credential.id);
          setForm({
            url: credential.url,
            name: credential.name,
            username: credential.username,
            password: "",
          });
        }}
        onDelete={(credential) =>
          setCredentials((prev) =>
            prev.filter((item) => item.id !== credential.id),
          )
        }
        onToggleReveal={(credential) =>
          setRevealed((prev) => {
            if (prev[credential.id] !== undefined) {
              const next = { ...prev };
              delete next[credential.id];
              return next;
            }
            return { ...prev, [credential.id]: "browser-secret-pw" };
          })
        }
        onCopyPassword={onCopy}
      />
    </LocaleProvider>
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("Ticket 04 v22 Web UI four-module decomposition (browser)", () => {
  it("drives RoutineFormCard and RoutineEditForm cadence labels, schedule switches, and busy Spinner", () => {
    window.localStorage.setItem("muse.locale", "en");
    const onSubmit = vi.fn();
    const onSave = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = render(
      <RoutineHarness
        onSubmit={onSubmit}
        onSave={onSave}
        onCancel={onCancel}
      />,
    );

    const cadenceLabel = document.querySelector(
      'label[for="routine-cron-input"]',
    );
    expect(cadenceLabel?.textContent).toBe("Routine cadence");
    expect(cadenceLabel?.textContent).not.toContain("Cron");

    fireEvent.click(screen.getByTestId("switch-locale-zh-CN"));
    expect(cadenceLabel?.textContent).toBe("常规任务频率");

    fireEvent.click(screen.getByTestId("routine-type-once"));
    expect(screen.getByTestId("routine-run-at-input")).toBeTruthy();
    expect(screen.getByTestId("routine-submit").textContent).toContain("创建提醒");

    fireEvent.click(screen.getByTestId("routine-type-cron"));
    expect(screen.getByTestId("routine-cron-input")).toBeTruthy();

    fireEvent.submit(screen.getByTestId("routine-form"));
    fireEvent.click(screen.getByTestId("routine-edit-save"));
    fireEvent.click(screen.getByTestId("routine-edit-cancel"));
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <RoutineHarness
        createBusy="create"
        editBusy={true}
        onSubmit={onSubmit}
        onSave={onSave}
        onCancel={onCancel}
      />,
    );
    expect(
      screen.getByTestId("routine-submit").getAttribute("aria-busy"),
    ).toBe("true");
    expect(
      screen.getByTestId("routine-submit").querySelector("svg.animate-spin"),
    ).toBeTruthy();
    expect(
      screen.getByTestId("routine-edit-save").getAttribute("aria-busy"),
    ).toBe("true");
    expect(
      screen.getByTestId("routine-edit-save").querySelector("svg.animate-spin"),
    ).toBeTruthy();
  });

  it("renders parsed inline Markdown and degrades unsafe URL and image schemes in Chromium", () => {
    const safeRender = render(
      <MarkdownContent
        content={[
          "[Wiki](https://en.wikipedia.org/wiki/Foo_(bar))",
          "<mailto:owner@example.com>",
          "https://example.com/bare。",
          "foo_bar_baz *em* `` `code` ``",
          "![Safe Pic](https://example.com/pic.png)",
        ].join(" ")}
      />,
    );
    const links = screen.getAllByTestId("markdown-link");
    expect(links.map((node) => node.getAttribute("href"))).toEqual([
      "https://en.wikipedia.org/wiki/Foo_(bar)",
      "mailto:owner@example.com",
      "https://example.com/bare",
    ]);
    expect(screen.getByTestId("markdown-image").getAttribute("src")).toBe(
      "https://example.com/pic.png",
    );
    const paragraph = screen.getByTestId("markdown-paragraph");
    expect(paragraph.querySelector("em")?.textContent).toBe("em");
    expect(paragraph.querySelector("code")?.textContent).toBe("`code`");
    expect(paragraph.textContent).toContain("foo_bar_baz");
    safeRender.unmount();

    const { container } = render(
      <MarkdownContent
        content={[
          "[BadJS](javascript:alert(1))",
          "[BadData](data:text/html,<script>alert(1)</script>)",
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

  it("supports SentinelPoliciesPanel create, busy Spinner, reorder, edit/cancel, toggle, and delete", () => {
    window.localStorage.setItem("muse.locale", "en");
    const { rerender } = render(<SentinelPolicyHarness busy={false} />);

    fireEvent.change(screen.getByTestId("policy-name-input"), {
      target: { value: "Allow docs GET" },
    });
    fireEvent.change(screen.getByTestId("policy-host-input"), {
      target: { value: "docs.example.com" },
    });
    fireEvent.click(screen.getByTestId("policy-enabled-checkbox"));
    fireEvent.click(screen.getByTestId("policy-submit"));

    let cards = screen.getAllByTestId("policy-card");
    expect(cards).toHaveLength(3);
    expect(cards[2]!.textContent).toContain("Allow docs GET");

    fireEvent.click(screen.getAllByTestId("policy-move-down")[0]!);
    cards = screen.getAllByTestId("policy-card");
    expect(cards[0]!.getAttribute("data-policy-id")).toBe("p2");
    expect(cards[1]!.getAttribute("data-policy-id")).toBe("p1");

    fireEvent.click(screen.getAllByTestId("policy-edit")[1]!);
    expect(
      (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
    ).toBe("Ask before POST");
    fireEvent.click(screen.getByTestId("policy-cancel-edit"));
    expect(
      (screen.getByTestId("policy-name-input") as HTMLInputElement).value,
    ).toBe("");

    fireEvent.click(screen.getAllByTestId("policy-toggle-enabled")[0]!);
    expect(
      screen.getAllByTestId("policy-toggle-enabled")[0]!.textContent,
    ).toBe("Disabled");

    fireEvent.click(screen.getAllByTestId("policy-delete")[2]!);
    expect(screen.getAllByTestId("policy-card")).toHaveLength(2);

    rerender(<SentinelPolicyHarness busy={true} />);
    expect(
      screen.getByTestId("sentinel-policy-form").getAttribute("aria-busy"),
    ).toBe("true");
    expect(
      screen.getByTestId("policy-submit").getAttribute("aria-busy"),
    ).toBe("true");
    expect(
      screen.getByTestId("policy-submit").querySelector("svg.animate-spin"),
    ).toBeTruthy();
  });

  it("supports SecureCredentialStorage create, edit, busy Spinner, reveal/hide, copy, delete, and single-translated notice", () => {
    window.localStorage.setItem("muse.locale", "zh-CN");
    const onCopy = vi.fn();
    const { rerender } = render(<CredentialHarness onCopy={onCopy} />);

    expect(screen.getByTestId("website-credential-notice").textContent).toBe(
      "Save",
    );

    fireEvent.change(screen.getByTestId("website-credential-url"), {
      target: { value: "https://app.example.com" },
    });
    fireEvent.change(screen.getByTestId("website-credential-name"), {
      target: { value: "App Login" },
    });
    fireEvent.change(screen.getByTestId("website-credential-username"), {
      target: { value: "me@example.com" },
    });
    fireEvent.change(screen.getByTestId("website-credential-password"), {
      target: { value: "new-pass" },
    });
    fireEvent.click(screen.getByTestId("website-credential-submit"));
    expect(screen.getAllByTestId("website-credential-row")).toHaveLength(2);

    fireEvent.click(screen.getAllByTestId("website-credential-edit")[0]!);
    expect(
      screen.getByTestId("website-credential-form").getAttribute("data-editing"),
    ).toBe("true");
    expect(
      (
        screen.getByTestId(
          "website-credential-password",
        ) as HTMLInputElement
      ).getAttribute("placeholder"),
    ).toBe("留空则保留已保存的密码");
    fireEvent.change(screen.getByTestId("website-credential-name"), {
      target: { value: "Portal Updated" },
    });
    fireEvent.click(screen.getByTestId("website-credential-submit"));
    expect(
      screen.getAllByTestId("website-credential-row")[0]!.textContent,
    ).toContain("Portal Updated");

    fireEvent.click(screen.getAllByTestId("website-credential-reveal")[0]!);
    expect(
      screen.getByTestId("website-credential-revealed-password").textContent,
    ).toBe("browser-secret-pw");
    fireEvent.click(screen.getAllByTestId("website-credential-reveal")[0]!);
    expect(screen.queryByTestId("website-credential-revealed-password")).toBeNull();

    fireEvent.click(screen.getAllByTestId("website-credential-copy")[0]!);
    expect(onCopy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getAllByTestId("website-credential-delete")[1]!);
    expect(screen.getAllByTestId("website-credential-row")).toHaveLength(1);

    rerender(<CredentialHarness busy={true} onCopy={onCopy} />);
    expect(
      screen.getByTestId("website-credential-form").getAttribute("aria-busy"),
    ).toBe("true");
    expect(
      screen.getByTestId("website-credential-submit").getAttribute("aria-busy"),
    ).toBe("true");
    expect(
      screen
        .getByTestId("website-credential-submit")
        .querySelector("svg.animate-spin"),
    ).toBeTruthy();
  });
});

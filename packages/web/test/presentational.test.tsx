import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  ApprovalDto,
  SystemFileEntryDto,
} from "@muse/shared";
import { LocaleProvider } from "../src/lib/i18n";
import { FloatingMenu } from "../src/components/ui/floating-menu";
import { FloatingPill } from "../src/components/ui/floating-pill";
import { ApprovalHistoryItem } from "../src/components/common/approval-history-item";
import { SystemFileRow } from "../src/components/common/system-file-row";
import { DocumentEditor } from "../src/components/common/document-editor";
import { Pin, Trash2 } from "lucide-react";

function wrap(node: React.ReactNode) {
  return <LocaleProvider>{node}</LocaleProvider>;
}

const approval: ApprovalDto = {
  id: "approval-1",
  runId: "run-1",
  threadId: "main",
  toolCallId: "call-1",
  toolName: "web_fetch",
  actionKind: "http",
  target: "nodeseek.com",
  method: "GET",
  path: "/api/attendance",
  params: { query: "random=true" },
  editedParams: null,
  status: "approved",
  decisionKind: "approved_always",
  decision: "approved_always",
  decisionScope: "always",
  riskLevel: "normal",
  riskCategory: null,
  canAlwaysAllow: true,
  site: "nodeseek.com",
  feedback: null,
  remember: true,
  policyId: "policy-1",
  policyRevoked: false,
  humanTitle: "把信息分享给 nodeseek.com",
  humanDescription: "Phoenix 想用脚本直接向 nodeseek.com 发送签到请求。",
  iconKind: "web",
  createdAt: "2026-12-17T14:00:00.000Z",
  expiresAt: "2026-12-18T14:00:00.000Z",
  decidedAt: "2026-12-17T14:00:00.000Z",
};

const entry: SystemFileEntryDto = {
  name: "HEARTBEAT.md",
  path: "HEARTBEAT.md",
  kind: "file",
  size: 113,
  updatedAt: "2026-12-18T05:00:00.000Z",
  description: "每 30 分钟巡检一次的待办清单。",
  editable: true,
  isCore: true,
};

describe("FloatingMenu", () => {
  it("shows menu items and invokes the selected action", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    render(
      <FloatingMenu
        position={{ x: 20, y: 30 }}
        items={[
          { id: "pin", label: "置顶", icon: Pin, testId: "menu-pin" },
          { id: "delete", label: "删除", icon: Trash2, danger: true, testId: "menu-delete" },
        ]}
        onSelect={onSelect}
        onClose={onClose}
      />,
    );
    expect(screen.getByTestId("floating-menu")).toBeTruthy();
    fireEvent.click(screen.getByTestId("menu-pin"));
    expect(onSelect).toHaveBeenCalledWith("pin");
    expect(screen.getByTestId("menu-delete").className).toContain("text-text-destructive");
  });
});

describe("FloatingPill", () => {
  it("opens the Live Browser and stops the running task from the pill", () => {
    const onOpen = vi.fn();
    const onAction = vi.fn();
    render(
      wrap(
        <FloatingPill
          testId="browser-floating-pill"
          title="浏览器"
          subtitle="提交抽奖搜索"
          actionLabel="停止任务"
          onOpen={onOpen}
          onAction={onAction}
        />,
      ),
    );
    expect(screen.getByText("浏览器")).toBeTruthy();
    expect(screen.getByText("提交抽奖搜索")).toBeTruthy();
    fireEvent.click(screen.getByTestId("browser-floating-pill-open"));
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("browser-floating-pill-stop"));
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("ApprovalHistoryItem", () => {
  it("renders human summary, decision and revokes always-allow policies", () => {
    const onRevoke = vi.fn();
    const now = new Date("2026-12-18T12:00:00.000Z");
    render(wrap(<ApprovalHistoryItem approval={approval} now={now} onRevoke={onRevoke} />));
    expect(screen.getByText("把信息分享给 nodeseek.com")).toBeTruthy();
    expect(screen.getByText("Phoenix 想用脚本直接向 nodeseek.com 发送签到请求。")).toBeTruthy();
    expect(screen.getByText(/始终允许网站 · 22小时前/)).toBeTruthy();
    fireEvent.click(screen.getByTestId("approval-history-toggle"));
    expect(screen.getByTestId("approval-history-details").textContent).toContain("random=true");
    fireEvent.click(screen.getByTestId("approval-history-revoke"));
    expect(onRevoke).toHaveBeenCalledWith("approval-1");
  });

  it("shows revoked state instead of the revoke button", () => {
    render(
      wrap(
        <ApprovalHistoryItem
          approval={{ ...approval, policyRevoked: true }}
          now={new Date("2026-12-18T12:00:00.000Z")}
        />,
      ),
    );
    expect(screen.getByText(/已撤销/)).toBeTruthy();
    expect(screen.queryByTestId("approval-history-revoke")).toBeNull();
  });
});

describe("SystemFileRow", () => {
  it("renders the System Files table columns and opens on click", () => {
    const onOpen = vi.fn();
    render(
      wrap(
        <table>
          <tbody>
            <SystemFileRow
              entry={entry}
              now={new Date("2026-12-18T12:00:00.000Z")}
              onOpen={onOpen}
            />
          </tbody>
        </table>,
      ),
    );
    const row = screen.getByTestId("system-file-row");
    expect(row.textContent).toContain("HEARTBEAT.md");
    expect(row.textContent).toContain("Text");
    expect(row.textContent).toContain("7h");
    expect(row.textContent).toContain("113 B");
    fireEvent.click(row);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});

describe("DocumentEditor", () => {
  it("renders the document title, toolbar, about callout and saved status", () => {
    const onChange = vi.fn();
    const onSave = vi.fn();
    render(
      wrap(
        <DocumentEditor
          documentKey="HEARTBEAT.md"
          revision={0}
          title="HEARTBEAT.md"
          description="每 30 分钟巡检一次的待办清单。"
          value={"# HEARTBEAT.md\n\nRecurring *checks* for your heartbeat worker."}
          dirty={false}
          saving={false}
          onChange={onChange}
          onSave={onSave}
          onRevert={() => undefined}
          onDownload={() => undefined}
          onDelete={() => undefined}
          onBack={() => undefined}
        />,
      ),
    );
    expect(screen.getByTestId("document-editor")).toBeTruthy();
    expect(screen.getByTestId("document-title")).toBeTruthy();
    expect(screen.getByText(/关于此文件/).textContent).toContain("每 30 分钟巡检");
    expect(screen.getByTestId("document-toolbar-bold")).toBeTruthy();
    expect(screen.getByTestId("document-toolbar-h1")).toBeTruthy();
    expect(screen.getByTestId("document-editor-content").innerHTML).toContain("<h1>HEARTBEAT.md</h1>");
    expect(screen.getByText("已保存")).toBeTruthy();
    fireEvent.click(screen.getByTestId("document-save-button"));
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});

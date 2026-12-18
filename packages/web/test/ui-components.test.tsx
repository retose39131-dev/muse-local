import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Inbox } from "lucide-react";
import { AlertBanner } from "../src/components/ui/alert-banner";
import { Badge } from "../src/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../src/components/ui/card";
import { Select } from "../src/components/ui/select";
import { Spinner } from "../src/components/ui/spinner";
import { SectionCard } from "../src/components/ui/card";
import { ConfirmBar } from "../src/components/ui/confirm-bar";
import { EmptyState } from "../src/components/ui/empty-state";
import { FormField } from "../src/components/ui/form-field";
import { Input } from "../src/components/ui/input";
import { ModalDialog } from "../src/components/ui/modal-dialog";
import { SegmentedControl } from "../src/components/ui/segmented-control";
import { Separator } from "../src/components/ui/separator";
import { Skeleton } from "../src/components/ui/skeleton";
import { Switch } from "../src/components/ui/switch";
import { Textarea } from "../src/components/ui/textarea";

describe("ModalDialog", () => {
  it("exposes an accessible labelled dialog and closes via backdrop, Escape and close button", () => {
    const onClose = vi.fn();
    render(
      <ModalDialog title="设置" onClose={onClose} testId="demo-modal">
        <button type="button" data-testid="modal-close" onClick={onClose}>
          关闭
        </button>
      </ModalDialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "设置" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByTestId("demo-modal")).toBe(dialog);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(dialog);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByTestId("modal-close"));
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("keeps the dialog open on inner clicks", () => {
    const onClose = vi.fn();
    render(
      <ModalDialog title="详情" onClose={onClose}>
        <div data-testid="inner">内容</div>
      </ModalDialog>,
    );
    fireEvent.click(screen.getByTestId("inner"));
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe("SectionCard and Badge", () => {
  it("renders heading, description, action and children", () => {
    render(
      <SectionCard
        title="Live Browser"
        description="Watch the Sandbox browser"
        action={<button type="button">Open</button>}
        data-testid="section-card"
      >
        <p>Body</p>
      </SectionCard>,
    );
    expect(screen.getByTestId("section-card").textContent).toContain("Live Browser");
    expect(screen.getByText("Watch the Sandbox browser")).toBeTruthy();
    expect(screen.getByText("Body")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
  });

  it("renders badge text with tone variants", () => {
    render(
      <>
        <Badge tone="danger">Budget exceeded</Badge>
        <Badge tone="success">Within budget</Badge>
      </>,
    );
    expect(screen.getByText("Budget exceeded")).toBeTruthy();
    expect(screen.getByText("Within budget")).toBeTruthy();
  });

  it("composes Card sections with title, description, content and footer", () => {
    render(
      <Card data-testid="card">
        <CardHeader>
          <CardTitle>Live Browser</CardTitle>
          <CardDescription>Watch the Sandbox browser</CardDescription>
        </CardHeader>
        <CardContent>Body</CardContent>
        <CardFooter>
          <button type="button">Open</button>
        </CardFooter>
      </Card>,
    );
    expect(screen.getByTestId("card").textContent).toContain("Live Browser");
    expect(screen.getByText("Watch the Sandbox browser")).toBeTruthy();
    expect(screen.getByText("Body")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open" })).toBeTruthy();
  });

  it("renders a select with options and emits changes", () => {
    const onChange = vi.fn();
    render(
      <Select aria-label="模式" defaultValue="light" onChange={onChange}>
        <option value="light">浅色</option>
        <option value="dark">深色</option>
      </Select>,
    );
    const select = screen.getByLabelText("模式");
    fireEvent.change(select, { target: { value: "dark" } });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("option", { name: "深色" })).toBeTruthy();
  });

  it("marks the spinner as decorative", () => {
    const { container } = render(<Spinner />);
    expect(container.querySelector("[aria-hidden='true']")).toBeTruthy();
  });
});

describe("SegmentedControl", () => {
  it("marks the active option and emits changes", () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        ariaLabel="主题"
        value="light"
        onChange={onChange}
        options={[
          { id: "light", label: "浅色", testId: "seg-light" },
          { id: "dark", label: "深色", testId: "seg-dark" },
        ]}
      />,
    );
    expect(screen.getByTestId("seg-light").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("seg-dark").getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByTestId("seg-dark"));
    expect(onChange).toHaveBeenCalledWith("dark");
  });
});

describe("EmptyState, AlertBanner, ConfirmBar", () => {
  it("renders an empty state with icon, description and action", () => {
    render(
      <EmptyState
        icon={Inbox}
        title="No memories yet"
        description="Add one above"
        action={<button type="button">New</button>}
      />,
    );
    expect(screen.getByText("No memories yet")).toBeTruthy();
    expect(screen.getByText("Add one above")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New" })).toBeTruthy();
  });

  it("uses alert semantics for error banners and status for ok banners", () => {
    render(
      <>
        <AlertBanner tone="error">Boom</AlertBanner>
        <AlertBanner tone="ok">Saved</AlertBanner>
      </>,
    );
    expect(screen.getByRole("alert").textContent).toContain("Boom");
    expect(screen.getByRole("status").textContent).toContain("Saved");
  });

  it("confirms and cancels from the confirmation bar", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmBar
        message="Delete this memory?"
        confirmLabel="删除"
        cancelLabel="取消"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("FormField and form controls", () => {
  it("links labels, descriptions and validation state", () => {
    render(
      <FormField
        label="邮箱"
        htmlFor="email"
        description="用于接收通知"
        error="格式无效"
      >
        <Input id="email" aria-invalid />
      </FormField>,
    );
    expect(screen.getByLabelText("邮箱")).toBeTruthy();
    expect(screen.getByText("用于接收通知")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("格式无效");
  });

  it("forwards textarea value changes", () => {
    const onChange = vi.fn();
    render(<Textarea aria-label="备注" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText("备注"), { target: { value: "hello" } });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("toggles the switch and tracks aria-checked", () => {
    const onCheckedChange = vi.fn();
    render(<Switch checked={false} onCheckedChange={onCheckedChange} ariaLabel="启用" />);
    const toggle = screen.getByRole("switch", { name: "启用" });
    expect(toggle.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(toggle);
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it("renders separator and skeleton semantics", () => {
    render(
      <>
        <Separator data-testid="sep" />
        <Skeleton data-testid="skeleton" />
      </>,
    );
    expect(screen.getByRole("separator")).toBeTruthy();
    expect(screen.getByTestId("skeleton").getAttribute("aria-hidden")).toBe("true");
  });
});

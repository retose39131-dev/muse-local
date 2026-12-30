import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MUSE_FONT_SIZE_UTILITIES, cn } from "../src/lib/utils";
import { Button } from "../src/components/ui/button";

describe("Muse typography-safe tailwind-merge", () => {
  it("keeps text-white when a Muse font-size utility is merged in", () => {
    const merged = cn(
      "bg-[var(--accent-action)] text-white",
      "h-8 px-3 text-footnote-medium",
    );
    expect(merged).toContain("text-white");
    expect(merged).toContain("text-footnote-medium");
  });

  it("registers every Muse custom font-size utility as a font-size class group", () => {
    const customSizes = [
      "text-title-1-emphasized",
      "text-title-2-medium",
      "text-title-3",
      "text-title-3-medium",
      "text-title-3-emphasized",
      "text-subheadline",
      "text-subheadline-medium",
      "text-subheadline-emphasized",
      "text-subheadline-large",
      "text-subheadline-large-medium",
      "text-footnote",
      "text-footnote-medium",
      "text-body-muse",
      "text-body-medium-muse",
      "text-body-emphasized",
      "text-body-status",
      "text-response",
      "text-caption-1",
      "text-caption-1-emphasized",
      "text-caption-2",
      "text-page-title",
    ];
    expect([...MUSE_FONT_SIZE_UTILITIES].sort()).toEqual([...customSizes].sort());
    for (const size of customSizes) {
      const merged = cn("text-white", size);
      expect(merged, `${size} must not drop text-white`).toContain("text-white");
      expect(merged).toContain(size);
    }
    // Two custom font sizes still conflict with each other.
    expect(cn("text-footnote", "text-caption-1")).toBe("text-caption-1");
  });

  it("keeps semantic foreground tokens on sm primary and danger Buttons", () => {
    render(
      <div>
        <Button variant="primary" size="sm" data-testid="primary-sm">
          保存
        </Button>
        <Button variant="danger" size="sm" data-testid="danger-sm">
          删除
        </Button>
      </div>,
    );
    const primaryClass = screen.getByTestId("primary-sm").className;
    expect(primaryClass).toContain("text-accent-foreground");
    expect(primaryClass).toContain("text-footnote-medium");
    const dangerClass = screen.getByTestId("danger-sm").className;
    expect(dangerClass).toContain("text-destructive-foreground");
    expect(dangerClass).toContain("text-footnote-medium");
  });
});

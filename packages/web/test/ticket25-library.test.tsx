import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../src/lib/i18n";
import { LibraryView } from "../src/components/views/library-view";

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => jsonResponse({ artifacts: [] })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Library create prompts", () => {
  it("sends a clean Chinese create_space instruction instead of mixed English", async () => {
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <LibraryView filter="web" onSendPrompt={onSendPrompt} />
      </LocaleProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("library-empty")).toBeTruthy());
    fireEvent.click(screen.getByTestId("library-create-button"));
    await waitFor(() => expect(screen.getByTestId("create-space-dialog")).toBeTruthy());
    fireEvent.click(screen.getByTestId("create-space-template-checklist"));
    fireEvent.click(screen.getByTestId("create-space-submit"));
    expect(onSendPrompt).toHaveBeenCalledTimes(1);
    const prompt = String(onSendPrompt.mock.calls[0]?.[0] ?? "");
    expect(prompt).toContain("create_space");
    expect(prompt).toMatch(/[\u4e00-\u9fff]/);
    expect(prompt).not.toMatch(/Create a new/i);
    expect(prompt).not.toContain("空间 in my Library");
  });

  it("sends a clean Chinese create_document instruction for documents", async () => {
    const onSendPrompt = vi.fn();
    render(
      <LocaleProvider>
        <LibraryView filter="documents" onSendPrompt={onSendPrompt} />
      </LocaleProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("library-empty")).toBeTruthy());
    fireEvent.click(screen.getByTestId("library-create-button"));
    const prompt = String(onSendPrompt.mock.calls[0]?.[0] ?? "");
    expect(prompt).toContain("create_document");
    expect(prompt).not.toMatch(/Create a new/i);
  });
});

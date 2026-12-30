import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArtifactDto, AssistantStatusResponse } from "@muse/shared";
import { useDrawerProfile } from "../src/hooks/use-drawer-profile";
import { useGoals } from "../src/hooks/use-goals";
import { useLibrary } from "../src/hooks/use-library";
import { usePassthroughDomains } from "../src/hooks/use-passthrough-domains";
import { useSandboxReset } from "../src/hooks/use-sandbox-reset";
import { api } from "../src/lib/api";
import * as errorsMod from "../src/lib/errors";
import { LocaleProvider, setCurrentLocale } from "../src/lib/i18n";

const CJK_RE = /[\u3400-\u9fff]/;

const SAMPLE_ARTIFACT: ArtifactDto = {
  id: "art-1",
  title: "Report",
  fileName: "report.md",
  kind: "markdown",
  mimeType: "text/markdown",
  size: 128,
  threadId: null,
  runId: null,
  createdAt: "2026-12-30T00:00:00.000Z",
};

function makeLocaleWrapper() {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <LocaleProvider>{children}</LocaleProvider>;
  };
}

function setTestLocale(locale: "zh-CN" | "en") {
  window.localStorage.setItem("muse.locale", locale);
  setCurrentLocale(locale);
}

describe("Ticket 06 v24: hook error notices wrap errorMessage() with translateError()", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    setCurrentLocale("zh-CN");
  });

  it("useSandboxReset wraps errorMessage output with translateError", async () => {
    setTestLocale("zh-CN");
    vi.spyOn(errorsMod, "errorMessage").mockReturnValueOnce(
      "Unable to load notification settings.",
    );
    vi.spyOn(api, "resetSandbox").mockRejectedValueOnce(new Error("raw"));

    const { result } = renderHook(() => useSandboxReset(), {
      wrapper: makeLocaleWrapper(),
    });

    await act(async () => {
      await result.current.handleReset();
    });

    expect(result.current.notice).toEqual({
      kind: "error",
      text: "无法加载通知设置。",
    });
  });

  it("usePassthroughDomains wraps errorMessage output with translateError via reportNotice", async () => {
    setTestLocale("zh-CN");
    const onNotice = vi.fn();
    vi.spyOn(errorsMod, "errorMessage").mockReturnValueOnce(
      "Unable to load notification settings.",
    );
    vi.spyOn(api, "createPassthroughDomain").mockRejectedValueOnce(
      new Error("raw"),
    );

    const { result } = renderHook(() => usePassthroughDomains({ onNotice }), {
      wrapper: makeLocaleWrapper(),
    });

    act(() => {
      result.current.setDomainDraft("example.com");
    });

    await act(async () => {
      await result.current.addDomain();
    });

    expect(result.current.notice).toEqual({
      kind: "error",
      text: "无法加载通知设置。",
    });
    expect(onNotice).toHaveBeenLastCalledWith({
      kind: "error",
      text: "无法加载通知设置。",
    });
  });

  it("useLibrary wraps errorMessage output with translateError through firstError in handleDeleteMany", async () => {
    setTestLocale("zh-CN");
    vi.spyOn(api, "artifacts").mockResolvedValueOnce({
      artifacts: [SAMPLE_ARTIFACT],
    });
    vi.spyOn(api, "deleteArtifact").mockRejectedValueOnce(new Error("raw"));
    vi.spyOn(errorsMod, "errorMessage").mockReturnValueOnce(
      "Something went wrong",
    );

    const { result } = renderHook(() => useLibrary("all"), {
      wrapper: makeLocaleWrapper(),
    });

    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      await result.current.handleDeleteMany([SAMPLE_ARTIFACT]);
    });

    expect(result.current.notice).toEqual({
      kind: "error",
      text: "出现了一些问题",
    });
  });

  it("useDrawerProfile wraps errorMessage output with translateError on setProfileNotice", async () => {
    setTestLocale("zh-CN");
    vi.spyOn(errorsMod, "errorMessage").mockReturnValueOnce(
      "Unable to load notification settings.",
    );
    vi.spyOn(api, "updateAssistantProfile").mockRejectedValueOnce(
      new Error("raw"),
    );
    const setStatus = vi.fn();
    const status: AssistantStatusResponse | null = null;

    const { result } = renderHook(
      () => useDrawerProfile({ status, setStatus }),
      { wrapper: makeLocaleWrapper() },
    );

    await act(async () => {
      await result.current.saveProfile({ name: "Muse Updated" });
    });

    expect(result.current.profileNotice).toBe("无法加载通知设置。");
  });

  for (const locale of ["zh-CN", "en"] as const) {
    it(`useGoals wraps errorMessage output with translateError in ${locale}`, async () => {
      setTestLocale(locale);
      vi.spyOn(api, "goals").mockRejectedValueOnce(new Error("raw"));
      vi.spyOn(api, "routines").mockResolvedValueOnce({ routines: [] });
      vi.spyOn(errorsMod, "errorMessage").mockReturnValueOnce(
        "Unable to load notification settings.",
      );

      const { result } = renderHook(() => useGoals(), {
        wrapper: makeLocaleWrapper(),
      });

      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });

      const expected =
        locale === "zh-CN"
          ? "无法加载通知设置。"
          : "Unable to load notification settings.";
      expect(result.current.notice).toEqual({ kind: "error", text: expected });
      if (locale === "en") {
        expect(result.current.notice?.text).not.toMatch(CJK_RE);
      }
    });
  }
});

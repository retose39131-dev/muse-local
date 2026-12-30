import type { ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ArtifactDto, AssistantStatusResponse } from "@muse/shared";
import { useAuthScreen } from "../src/hooks/use-auth";
import { useDrawerProfile } from "../src/hooks/use-drawer-profile";
import { useGoals } from "../src/hooks/use-goals";
import { useLibrary } from "../src/hooks/use-library";
import { usePassthroughDomains } from "../src/hooks/use-passthrough-domains";
import { useSandboxReset } from "../src/hooks/use-sandbox-reset";
import { ApiError, api } from "../src/lib/api";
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

describe("Ticket 06 v24: hook error notices and error setters localize failures through real API boundaries", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    setCurrentLocale("zh-CN");
  });

  it("useSandboxReset localizes API errors through real api.resetSandbox rejection", async () => {
    setTestLocale("zh-CN");
    vi.spyOn(api, "resetSandbox").mockRejectedValueOnce(
      new ApiError(500, "INTERNAL", "Unable to load notification settings."),
    );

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

  it("usePassthroughDomains localizes errors through reportNotice on real API failure", async () => {
    setTestLocale("zh-CN");
    const onNotice = vi.fn();
    vi.spyOn(api, "createPassthroughDomain").mockRejectedValueOnce(
      new Error("Unable to load notification settings."),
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

  it("useLibrary localizes non-Error fallback rejections through firstError in handleDeleteMany", async () => {
    setTestLocale("zh-CN");
    vi.spyOn(api, "artifacts").mockResolvedValueOnce({
      artifacts: [SAMPLE_ARTIFACT],
    });
    vi.spyOn(api, "deleteArtifact").mockRejectedValueOnce("unexpected string");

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

  it("useDrawerProfile localizes API errors into string profileNotice", async () => {
    setTestLocale("zh-CN");
    vi.spyOn(api, "updateAssistantProfile").mockRejectedValueOnce(
      new ApiError(500, "INTERNAL", "Unable to load notification settings."),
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
    it(`useGoals localizes real API errors in ${locale}`, async () => {
      setTestLocale(locale);
      vi.spyOn(api, "goals").mockRejectedValueOnce(
        new ApiError(500, "INTERNAL", "Unable to load notification settings."),
      );
      vi.spyOn(api, "routines").mockResolvedValueOnce({ routines: [] });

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

    it(`useAuthScreen localizes Passkey login ApiError in ${locale}`, async () => {
      setTestLocale(locale);
      vi.spyOn(api, "passkeyAvailability").mockResolvedValueOnce({
        available: true,
        count: 1,
      });
      vi.spyOn(api, "passkeyLoginOptions").mockRejectedValueOnce(
        new ApiError(503, "UNAVAILABLE", "Unable to reach Muse Local Control Plane."),
      );

      const { result } = renderHook(
        () => useAuthScreen({ mode: "login", onSuccess: vi.fn() }),
        { wrapper: makeLocaleWrapper() },
      );

      await act(async () => {
        await result.current.handlePasskeyLogin();
      });

      const expected =
        locale === "zh-CN"
          ? "无法连接到 Muse 本地控制面。"
          : "Unable to reach Muse Local Control Plane.";
      expect(result.current.error).toBe(expected);
      if (locale === "en") {
        expect(result.current.error).not.toMatch(CJK_RE);
      }
    });
  }
});

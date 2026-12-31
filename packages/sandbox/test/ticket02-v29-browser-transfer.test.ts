import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { BrowserActionsHost } from "../src/browser-capture-actions.js";
import {
  downloadFile as downloadFromFacade,
  sanitizeDownloadFilename as sanitizeFromFacade,
  uploadFiles as uploadFromFacade,
} from "../src/browser-transfer-actions.js";
import {
  type DownloadBrowserInput,
  downloadFile,
  sanitizeDownloadFilename,
} from "../src/browser-download-actions.js";
import {
  type UploadBrowserInput,
  uploadFiles,
} from "../src/browser-upload-actions.js";
import { createTempDir } from "./browser-helpers.js";

function createGuardedHost(workspaceRoot: string): {
  host: BrowserActionsHost;
  ensurePageCalls: string[];
} {
  const ensurePageCalls: string[] = [];
  const host: BrowserActionsHost = {
    workspaceRoot,
    maxTextChars: 1_000,
    maxDownloadBytes: 8,
    defaultTimeoutMs: 5_000,
    ensurePage: async (runId) => {
      ensurePageCalls.push(runId);
      throw new Error("ensurePage should not be reached");
    },
    rememberTitle: () => undefined,
    findPage: () => null,
    getPage: () => null,
    setActiveRun: () => undefined,
    getActiveRunId: () => null,
    activePage: () => null,
    closePage: async () => false,
    tabStates: () => [],
  };
  return { host, ensurePageCalls };
}

describe("Ticket 02 v29 browser transfer decomposition", () => {
  it("keeps browser-transfer-actions as the public facade over download and upload modules", () => {
    expect(downloadFromFacade).toBe(downloadFile);
    expect(uploadFromFacade).toBe(uploadFiles);
    expect(sanitizeFromFacade).toBe(sanitizeDownloadFilename);

    const downloadInput: DownloadBrowserInput = {
      url: "https://example.com/archive/report.txt",
    };
    const uploadInput: UploadBrowserInput = { paths: ["docs/report.txt"] };
    expect(downloadInput.url).toBe("https://example.com/archive/report.txt");
    expect(uploadInput.paths).toEqual(["docs/report.txt"]);
  });

  it("sanitizes untrusted download filenames into bounded leaf names", () => {
    expect(sanitizeDownloadFilename("../../Q4 Report (final)!.pdf")).toBe(
      "Q4_Report_final_.pdf",
    );
    expect(sanitizeDownloadFilename("C:\\temp\\notes.txt")).toBe("notes.txt");
    expect(sanitizeDownloadFilename("..")).toMatch(/^download-\d+\.bin$/);
    const longName = sanitizeDownloadFilename(`${"a".repeat(240)}.txt`);
    expect(longName.length).toBeLessThanOrEqual(180);
    expect(longName.startsWith("a")).toBe(true);
  });

  it("validates download targets and workspace destinations before creating a browser page", async () => {
    const temp = await createTempDir("ticket02-v29-download");
    try {
      const workspaceRoot = path.join(temp.dir, "workspace");
      await mkdir(path.join(workspaceRoot, "reports"), { recursive: true });
      const { host, ensurePageCalls } = createGuardedHost(workspaceRoot);

      await expect(
        downloadFromFacade(host, { savePath: "reports/report.txt" }),
      ).rejects.toMatchObject({ code: "INVALID_TARGET", status: 400 });
      await expect(
        downloadFromFacade(host, {
          url: "https://example.com/report.txt",
          savePath: "../escape.txt",
        }),
      ).rejects.toMatchObject({ code: "PATH_ESCAPE", status: 403 });
      await expect(
        downloadFromFacade(host, {
          url: "https://example.com/report.txt",
          savePath: ".",
        }),
      ).rejects.toMatchObject({ code: "INVALID_PATH", status: 400 });
      await expect(
        downloadFromFacade(host, {
          url: "https://example.com/report.txt",
          savePath: "reports",
        }),
      ).rejects.toMatchObject({ code: "IS_DIRECTORY", status: 400 });
      expect(ensurePageCalls).toEqual([]);

      await expect(
        downloadFromFacade(host, {
          url: "https://example.com/report.txt",
          savePath: "reports/valid.txt",
        }),
      ).rejects.toThrow("ensurePage should not be reached");
      expect(ensurePageCalls).toEqual(["download"]);
    } finally {
      await temp.cleanup();
    }
  });

  it("validates upload paths and sizes before creating a browser page", async () => {
    const temp = await createTempDir("ticket02-v29-upload");
    try {
      const workspaceRoot = path.join(temp.dir, "workspace");
      await mkdir(path.join(workspaceRoot, "docs"), { recursive: true });
      await writeFile(path.join(workspaceRoot, "docs", "alpha.txt"), "alpha");
      const { host, ensurePageCalls } = createGuardedHost(workspaceRoot);

      await expect(
        uploadFromFacade(host, { selector: "#file", paths: [] }),
      ).rejects.toMatchObject({ code: "INVALID_UPLOAD_PATHS", status: 400 });
      await expect(
        uploadFromFacade(host, {
          selector: "#file",
          paths: ["../escape.txt"],
        }),
      ).rejects.toMatchObject({ code: "PATH_ESCAPE", status: 403 });
      await expect(
        uploadFromFacade(host, {
          selector: "#file",
          paths: ["."],
        }),
      ).rejects.toMatchObject({ code: "INVALID_PATH", status: 400 });
      await expect(
        uploadFromFacade(host, {
          selector: "#file",
          paths: ["docs/missing.txt"],
        }),
      ).rejects.toMatchObject({ code: "FILE_NOT_FOUND", status: 400 });
      await expect(
        uploadFromFacade(host, {
          selector: "#file",
          paths: ["docs"],
        }),
      ).rejects.toMatchObject({ code: "NOT_A_FILE", status: 400 });
      expect(ensurePageCalls).toEqual([]);

      await expect(
        uploadFromFacade(host, {
          selector: "#file",
          paths: ["docs/alpha.txt"],
        }),
      ).rejects.toThrow("ensurePage should not be reached");
      expect(ensurePageCalls).toEqual(["upload"]);
    } finally {
      await temp.cleanup();
    }
  });
});

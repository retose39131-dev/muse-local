import { z } from "zod";
import type { RunDto } from "./chat.js";

export const BROWSER_VNC_PATH = "/api/browser/vnc";

export interface BrowserTabDto {
  runId: string;
  threadId: string | null;
  url: string;
  title: string;
}

export interface BrowserStateDto {
  available: boolean;
  activeRunId: string | null;
  activeThreadId: string | null;
  url: string;
  title: string;
  takeoverLocked: boolean;
  takeoverThreadId: string | null;
  takeoverRunId: string | null;
  tabs: BrowserTabDto[];
  vncPath: string;
  detail?: string;
}

export const browserTakeoverRequestSchema = z
  .object({
    threadId: z.string().trim().min(1).max(120).optional(),
    runId: z.string().trim().min(1).max(120).optional(),
  })
  .default({});

export type BrowserTakeoverRequest = z.infer<
  typeof browserTakeoverRequestSchema
>;

export const browserReleaseRequestSchema = z
  .object({
    threadId: z.string().trim().min(1).max(120).optional(),
    runId: z.string().trim().min(1).max(120).optional(),
  })
  .default({});

export type BrowserReleaseRequest = z.infer<typeof browserReleaseRequestSchema>;

export interface BrowserStateResponse {
  browser: BrowserStateDto;
}

export interface BrowserTakeoverResponse {
  browser: BrowserStateDto;
  run: RunDto | null;
}

export interface BrowserReleaseResponse {
  browser: BrowserStateDto;
  run: RunDto | null;
  page: {
    url: string;
    title: string;
    text: string;
  } | null;
}

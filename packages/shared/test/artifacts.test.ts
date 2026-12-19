import { describe, expect, it } from "vitest";
import {
  ARTIFACT_KINDS,
  artifactKindForFileName,
  isArtifactKind,
  mimeTypeForFileName,
} from "../src/index.js";

describe("first-class audio and video artifacts", () => {
  it("includes audio and video in ARTIFACT_KINDS", () => {
    expect(ARTIFACT_KINDS).toEqual(
      expect.arrayContaining(["audio", "video"]),
    );
    expect(isArtifactKind("audio")).toBe(true);
    expect(isArtifactKind("video")).toBe(true);
  });

  it("maps audio extensions to MIME types and the audio kind", () => {
    const cases: Array<[string, string]> = [
      ["podcast.mp3", "audio/mpeg"],
      ["voice.wav", "audio/wav"],
      ["briefing.m4a", "audio/mp4"],
      ["ambient.ogg", "audio/ogg"],
      ["stream.aac", "audio/aac"],
      ["lossless.flac", "audio/flac"],
    ];
    for (const [fileName, mimeType] of cases) {
      expect(mimeTypeForFileName(fileName)).toBe(mimeType);
      expect(artifactKindForFileName(fileName, mimeType)).toBe("audio");
    }
  });

  it("maps video extensions to MIME types and the video kind", () => {
    const cases: Array<[string, string]> = [
      ["demo.mp4", "video/mp4"],
      ["clip.webm", "video/webm"],
      ["take.mov", "video/quicktime"],
    ];
    for (const [fileName, mimeType] of cases) {
      expect(mimeTypeForFileName(fileName)).toBe(mimeType);
      expect(artifactKindForFileName(fileName, mimeType)).toBe("video");
    }
  });

  it("falls back to the MIME family when the extension is unknown", () => {
    expect(artifactKindForFileName("upload.bin", "audio/mpeg")).toBe("audio");
    expect(artifactKindForFileName("upload.bin", "video/webm")).toBe("video");
  });
});

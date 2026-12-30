import { describe, expect, it } from "vitest";
import {
  injectSpacePreviewStyles,
  injectSpaceRuntimeBridge,
} from "../src/lib/space-bridge";

describe("space-bridge HTML injection hardening", () => {
  it("does not mis-inject into <header> or interpret String.replace $ tokens in state", () => {
    const html = "<html><header>Top</header><head><title>Space</title></head><body><h1>Hi</h1></body></html>";
    const out = injectSpaceRuntimeBridge(html, "sp-1", {
      note: "price $100 $& $' </script><script>alert(1)</script>",
      __proto__: { polluted: true },
    });

    expect(out).toContain("<header>Top</header><head><script data-muse-space-bridge>");
    expect(out).not.toContain("</script><script>alert(1)</script>");
    expect(out).toContain("\\u003c/script\\u003e");
    // Ensure `$'` did not duplicate the rest of the HTML document inside the script.
    expect(out.match(/<\/html>/g)).toHaveLength(1);
    expect(out).toContain("JSON.parse(");
    expect(out).toContain("hasOwn.call(state,\"__controls\")");
  });

  it("injects preview scrollbar-hiding styles into <head> without touching <header>", () => {
    const html = "<!doctype html><html lang=\"zh\"><header>Nav</header><head></head><body>Body</body></html>";
    const out = injectSpacePreviewStyles(html);
    expect(out).toContain("<header>Nav</header><head><style data-muse-preview-lock>");
    expect(injectSpacePreviewStyles(null)).toBe("");
  });
});

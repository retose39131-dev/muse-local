/** Copies plain text to the system clipboard with an execCommand fallback. */
export async function copyTextToClipboard(payload: string): Promise<void> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    await navigator.clipboard.writeText(payload);
    return;
  }
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const textarea = document.createElement("textarea");
    textarea.value = payload;
    textarea.setAttribute("readonly", "true");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    try {
      textarea.select();
      const copied =
        typeof document.execCommand === "function" &&
        document.execCommand("copy");
      if (!copied) throw new Error("Clipboard copy failed");
      return;
    } finally {
      textarea.remove();
    }
  }
  throw new Error("Clipboard unavailable");
}

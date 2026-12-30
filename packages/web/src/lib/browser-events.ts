export const OPEN_BROWSER_EVENT = "muse-open-browser";

/** Dispatches the shell-level Live Browser open event without inline DOM calls in JSX. */
export function dispatchOpenBrowserEvent(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(OPEN_BROWSER_EVENT));
}

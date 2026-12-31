import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import "../../src/styles.css";

// Headless Chromium can blur one test iframe while another test file focuses;
// keep that harness-only focus transition from dismissing Radix menus mid-test.
window.addEventListener(
  "blur",
  (event) => {
    if (event.target === window) event.stopImmediatePropagation();
  },
  true,
);

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark");
  window.localStorage.clear();
});

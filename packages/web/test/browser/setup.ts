import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import "../../src/styles.css";

afterEach(() => {
  cleanup();
  document.documentElement.classList.remove("dark");
  window.localStorage.clear();
});

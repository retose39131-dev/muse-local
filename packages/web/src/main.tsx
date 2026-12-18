import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { LocaleProvider } from "./lib/i18n";
import {
  applyAccent,
  applyTheme,
  getInitialAccent,
  getInitialTheme,
} from "./lib/theme";
import "./styles.css";

applyTheme(getInitialTheme());
applyAccent(getInitialAccent());

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Web Push requires HTTPS or localhost; registration failures are non-fatal.
    });
  });
}

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Missing #root element");
}

createRoot(rootElement).render(
  <StrictMode>
    <LocaleProvider>
      <App />
    </LocaleProvider>
  </StrictMode>,
);

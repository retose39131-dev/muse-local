import { Globe2, Moon, Sun } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import type { Theme } from "../../lib/theme";
import { cn } from "../../lib/utils";

export interface ModelSettingsAppearancePanelProps {
  theme?: Theme;
  onSetTheme?: (theme: Theme) => void;
  onSelectLocale: (locale: "zh-CN" | "en") => void;
}

export function ModelSettingsAppearancePanel({
  theme,
  onSetTheme,
  onSelectLocale,
}: ModelSettingsAppearancePanelProps) {
  const { t, locale } = useI18n();
  return (
          <section
            aria-labelledby="appearance-heading"
            className="mt-8 rounded-2xl border border-fill-divider bg-bg-secondary p-4"
          >
            <h2 id="appearance-heading" className="text-[13px] font-semibold text-text-primary">
              {t("Appearance & language")}
            </h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-[11.5px] font-medium text-text-secondary">{t("Appearance")}</p>
                <div className="mt-1.5 flex gap-2">
                  <button
                    type="button"
                    data-testid="settings-theme-light"
                    aria-pressed={theme !== "dark"}
                    onClick={() => onSetTheme?.("light")}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-fill-primary px-3 py-2 text-[12px] font-medium transition",
                      theme !== "dark"
                        ? "border-text-primary text-text-primary shadow-sm"
                        : "border-fill-divider text-text-secondary hover:text-text-primary",
                    )}
                  >
                    <Sun className="size-3.5" />
                    {t("Light mode")}
                  </button>
                  <button
                    type="button"
                    data-testid="settings-theme-dark"
                    aria-pressed={theme === "dark"}
                    onClick={() => onSetTheme?.("dark")}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-fill-primary px-3 py-2 text-[12px] font-medium transition",
                      theme === "dark"
                        ? "border-text-primary text-text-primary shadow-sm"
                        : "border-fill-divider text-text-secondary hover:text-text-primary",
                    )}
                  >
                    <Moon className="size-3.5" />
                    {t("Dark mode")}
                  </button>
                </div>
              </div>
              <div>
                <p className="text-[11.5px] font-medium text-text-secondary">{t("Language")}</p>
                <div className="mt-1.5 flex gap-2">
                  <button
                    type="button"
                    data-testid="settings-language-zh"
                    aria-pressed={locale === "zh-CN"}
                    onClick={() => onSelectLocale("zh-CN")}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-fill-primary px-3 py-2 text-[12px] font-medium transition",
                      locale === "zh-CN"
                        ? "border-text-primary text-text-primary shadow-sm"
                        : "border-fill-divider text-text-secondary hover:text-text-primary",
                    )}
                  >
                    <Globe2 className="size-3.5" />
                    {t("Chinese")}
                  </button>
                  <button
                    type="button"
                    data-testid="settings-language-en"
                    aria-pressed={locale === "en"}
                    onClick={() => onSelectLocale("en")}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border bg-fill-primary px-3 py-2 text-[12px] font-medium transition",
                      locale === "en"
                        ? "border-text-primary text-text-primary shadow-sm"
                        : "border-fill-divider text-text-secondary hover:text-text-primary",
                    )}
                  >
                    <Globe2 className="size-3.5" />
                    {t("English")}
                  </button>
                </div>
              </div>
            </div>
          </section>
  );
}

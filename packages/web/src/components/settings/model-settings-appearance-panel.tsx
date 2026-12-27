import { Globe2, Moon, Sun } from "lucide-react";
import { useI18n } from "../../lib/i18n";
import type { Theme } from "../../lib/theme";
import { SegmentedControl } from "../ui/segmented-control";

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
          <div className="mt-1.5">
            <SegmentedControl<"light" | "dark">
              ariaLabel={t("Appearance")}
              value={theme === "dark" ? "dark" : "light"}
              onChange={(next) => onSetTheme?.(next)}
              options={[
                {
                  id: "light",
                  label: t("Light mode"),
                  icon: Sun,
                  testId: "settings-theme-light",
                },
                {
                  id: "dark",
                  label: t("Dark mode"),
                  icon: Moon,
                  testId: "settings-theme-dark",
                },
              ]}
            />
          </div>
        </div>
        <div>
          <p className="text-[11.5px] font-medium text-text-secondary">{t("Language")}</p>
          <div className="mt-1.5">
            <SegmentedControl<"zh-CN" | "en">
              ariaLabel={t("Language")}
              value={locale === "en" ? "en" : "zh-CN"}
              onChange={(next) => onSelectLocale(next)}
              options={[
                {
                  id: "zh-CN",
                  label: t("Chinese"),
                  icon: Globe2,
                  testId: "settings-language-zh",
                },
                {
                  id: "en",
                  label: t("English"),
                  icon: Globe2,
                  testId: "settings-language-en",
                },
              ]}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

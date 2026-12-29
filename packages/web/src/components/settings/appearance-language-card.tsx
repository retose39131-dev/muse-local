import { Globe2, Monitor, Moon, Sun } from "lucide-react";
import { useI18n, type Locale } from "../../lib/i18n";
import { ACCENT_OPTIONS, type AccentColor, type Theme } from "../../lib/theme";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { ColorSwatchPicker } from "../ui/color-swatch-picker";
import { SectionLabel } from "../ui/form-field";
import { SegmentedControl } from "../ui/segmented-control";

export interface AppearanceLanguageCardProps {
  locale: Locale;
  onSelectLocale: (locale: Locale) => void;
  theme: Theme;
  onSetTheme: (theme: Theme) => void;
  accent: AccentColor;
  onSetAccent: (accent: AccentColor) => void;
}

/** Presentational Language & Appearance cards used by General Settings. */
export function AppearanceLanguageCard({
  locale,
  onSelectLocale,
  theme,
  onSetTheme,
  accent,
  onSetAccent,
}: AppearanceLanguageCardProps) {
  const { t } = useI18n();

  return (
    <>
      <Card variant="grouped">
        <CardHeader className="flex-row items-center gap-2 p-2.5">
          <Globe2 className="size-4 text-text-secondary" aria-hidden="true" />
          <CardTitle>{t("Language")}</CardTitle>
          <SegmentedControl<Locale>
            size="sm"
            className="ml-auto w-[180px]"
            ariaLabel={t("Language")}
            value={locale}
            onChange={onSelectLocale}
            options={[
              {
                id: "zh-CN",
                label: t("Chinese"),
                testId: "settings-language-zh",
              },
              {
                id: "en",
                label: t("English"),
                testId: "settings-language-en",
              },
            ]}
          />
        </CardHeader>
      </Card>

      <section className="flex flex-col gap-2">
        <SectionLabel>{t("Appearance")}</SectionLabel>
        <Card variant="grouped">
          <CardContent className="flex flex-col gap-4 p-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-text-primary">
              {t("Mode")}
            </span>
            <SegmentedControl<Theme>
              className="ml-auto w-[118px]"
              iconOnly
              ariaLabel={t("Theme")}
              value={theme}
              onChange={onSetTheme}
              options={[
                {
                  id: "light",
                  icon: Sun,
                  ariaLabel: t("Light mode"),
                  testId: "settings-theme-light",
                },
                {
                  id: "dark",
                  icon: Moon,
                  ariaLabel: t("Dark mode"),
                  testId: "settings-theme-dark",
                },
                {
                  id: "system",
                  icon: Monitor,
                  ariaLabel: t("Follow system"),
                  testId: "settings-theme-system",
                },
              ]}
            />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[13.5px] font-semibold text-text-primary">
              {t("Accent color")}
            </span>
            <ColorSwatchPicker
              className="ml-auto"
              ariaLabel={t("Accent color")}
              value={accent}
              onValueChange={(value) => onSetAccent(value as AccentColor)}
              colors={ACCENT_OPTIONS.map((option) => ({
                value: option.id,
                label: t(option.label),
                color: option.swatch,
                testId: `accent-${option.id}`,
              }))}
            />
          </div>
          </CardContent>
        </Card>
      </section>
    </>
  );
}

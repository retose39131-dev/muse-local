import { Monitor, Moon, Sun } from "lucide-react";
import { useI18n, type Locale } from "../../lib/i18n";
import { ACCENT_OPTIONS, type AccentColor, type Theme } from "../../lib/theme";
import { SettingRow, SettingsGroup } from "../common/setting-row";
import { ColorSwatchPicker } from "../ui/color-swatch-picker";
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
      <SettingsGroup>
        <SettingRow
          testId="general-language-row"
          label={t("Language")}
          control={
            <SegmentedControl<Locale>
              size="sm"
              className="w-44"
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
          }
        />
      </SettingsGroup>

      <SettingsGroup label={t("Appearance")} divided>
        <SettingRow
          label={t("Mode")}
          control={
            <SegmentedControl<Theme>
              className="w-32"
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
          }
        />
        <SettingRow
          label={t("Accent color")}
          control={
            <ColorSwatchPicker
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
          }
        />
      </SettingsGroup>
    </>
  );
}

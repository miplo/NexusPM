import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { persistLocale, SUPPORTED_LOCALES, type SupportedLocale } from "@core/i18n";
import { cn } from "@shared/utils/cn";

export function LocaleToggle() {
  const { i18n, t } = useTranslation();
  const current = (i18n.language?.slice(0, 2) as SupportedLocale) || "fr";

  const handleSelect = (locale: SupportedLocale) => {
    void i18n.changeLanguage(locale);
    persistLocale(locale);
  };

  return (
    <div
      role="group"
      aria-label={t("locale.label")}
      className="inline-flex items-center rounded-lg border border-border-default bg-bg-secondary p-0.5"
    >
      <Languages className="mx-2 h-3.5 w-3.5 text-text-muted" />
      {SUPPORTED_LOCALES.map((locale) => {
        const active = current === locale;
        return (
          <button
            key={locale}
            type="button"
            onClick={() => handleSelect(locale)}
            aria-pressed={active}
            className={cn(
              "rounded-md px-2 py-1 text-xs font-semibold uppercase transition-colors cursor-pointer",
              active
                ? "bg-bg-elevated text-brand-600 shadow-xs dark:text-brand-500"
                : "text-text-secondary hover:text-text-primary",
            )}
          >
            {locale}
          </button>
        );
      })}
    </div>
  );
}

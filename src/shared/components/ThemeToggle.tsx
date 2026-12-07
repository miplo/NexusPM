import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useThemeStore, type ThemeMode } from "@core/theme/useThemeStore";
import { cn } from "@shared/utils/cn";

const OPTIONS: { value: ThemeMode; icon: typeof Sun; key: string }[] = [
  { value: "light", icon: Sun, key: "theme.light" },
  { value: "dark", icon: Moon, key: "theme.dark" },
  { value: "system", icon: Monitor, key: "theme.system" },
];

export function ThemeToggle() {
  const { t } = useTranslation();
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);

  return (
    <div
      role="group"
      aria-label={t("theme.label")}
      className="inline-flex items-center rounded-lg border border-border-default bg-bg-secondary p-0.5"
    >
      {OPTIONS.map(({ value, icon: Icon, key }) => {
        const active = mode === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setMode(value)}
            aria-pressed={active}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer",
              active
                ? "bg-bg-elevated text-text-primary shadow-xs"
                : "text-text-secondary hover:text-text-primary",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{t(key)}</span>
          </button>
        );
      })}
    </div>
  );
}

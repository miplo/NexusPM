import { cn } from "@shared/utils/cn";

export const NEXUS_COLORS = [
  "#6366F1",
  "#3B82F6",
  "#10B981",
  "#F59E0B",
  "#EF4444",
  "#EC4899",
  "#8B5CF6",
  "#64748B",
] as const;

export interface ColorPickerProps {
  label?: string;
  value: string;
  onChange: (color: string) => void;
}

export function ColorPicker({ label, value, onChange }: ColorPickerProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {label ? <span className="text-xs font-medium text-text-secondary">{label}</span> : null}
      <div className="flex flex-wrap items-center gap-2">
        {NEXUS_COLORS.map((color) => {
          const active = value.toLowerCase() === color.toLowerCase();
          return (
            <button
              key={color}
              type="button"
              onClick={() => onChange(color)}
              aria-label={`Couleur ${color}`}
              aria-pressed={active}
              className={cn(
                "h-6 w-6 rounded-full transition-transform cursor-pointer",
                active
                  ? "scale-110 ring-2 ring-offset-2 ring-offset-bg-elevated ring-brand-500"
                  : "hover:scale-105",
              )}
              style={{ backgroundColor: color }}
            />
          );
        })}
      </div>
    </div>
  );
}

import { cn } from "@shared/utils/cn";

export const NEXUS_COLORS = [
  // Bleus, Indigos & Violets
  "#6366F1",
  "#4F46E5",
  "#3B82F6",
  "#0EA5E9",
  "#06B6D4",
  "#8B5CF6",
  "#A855F7",
  "#D946EF",
  // Verts, Turquoises & Jaunes/Oranges
  "#14B8A6",
  "#10B981",
  "#22C55E",
  "#84CC16",
  "#EAB308",
  "#F59E0B",
  "#F97316",
  "#FB923C",
  // Rouges, Roses, Terres & Neutres
  "#EF4444",
  "#DC2626",
  "#F43F5E",
  "#EC4899",
  "#92400E",
  "#78716C",
  "#64748B",
  "#334155",
] as const;

export interface ColorPickerProps {
  label?: string;
  value: string;
  onChange: (color: string) => void;
  compact?: boolean;
}

export function ColorPicker({ label, value, onChange, compact = false }: ColorPickerProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {label ? <span className="text-xs font-medium text-text-secondary">{label}</span> : null}
      <div
        className={cn(
          "grid grid-cols-8 gap-1.5",
          compact ? "max-w-[216px]" : "max-w-[272px]",
        )}
      >
        {NEXUS_COLORS.map((color) => {
          const active = value.toLowerCase() === color.toLowerCase();
          return (
            <button
              key={color}
              type="button"
              onClick={() => onChange(color)}
              title={color}
              aria-label={`Couleur ${color}`}
              aria-pressed={active}
              className={cn(
                compact ? "h-5 w-5" : "h-6 w-6",
                "rounded-full transition-transform cursor-pointer border border-black/10 dark:border-white/10",
                active
                  ? "scale-110 ring-2 ring-offset-2 ring-offset-bg-elevated ring-brand-500"
                  : "hover:scale-110",
              )}
              style={{ backgroundColor: color }}
            />
          );
        })}
      </div>
    </div>
  );
}

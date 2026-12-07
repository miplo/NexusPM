import type { HTMLAttributes } from "react";
import { cn } from "@shared/utils/cn";

export type BadgeVariant = "brand" | "success" | "warning" | "danger" | "neutral";

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

const variantStyles: Record<BadgeVariant, string> = {
  brand: "bg-brand-50 text-brand-700 border-brand-100 dark:text-brand-500",
  success: "bg-emerald-500/10 text-emerald-700 border-emerald-500/20 dark:text-emerald-300",
  warning: "bg-amber-500/10 text-amber-700 border-amber-500/20 dark:text-amber-300",
  danger: "bg-rose-500/10 text-rose-700 border-rose-500/20 dark:text-rose-300",
  neutral: "bg-bg-secondary text-text-secondary border-border-default",
};

export function Badge({ variant = "neutral", className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        variantStyles[variant],
        className,
      )}
      {...props}
    />
  );
}

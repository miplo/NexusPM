import type { SelectHTMLAttributes } from "react";
import { cn } from "@shared/utils/cn";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
}

export function Select({ label, id, className, children, ...props }: SelectProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={id} className="text-xs font-medium text-text-secondary">
          {label}
        </label>
      ) : null}
      <select
        id={id}
        className={cn(
          "h-9 w-full rounded-lg border border-border-default bg-bg-primary px-3 text-sm text-text-primary",
          "transition-colors focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
          "disabled:opacity-50",
          className,
        )}
        {...props}
      >
        {children}
      </select>
    </div>
  );
}

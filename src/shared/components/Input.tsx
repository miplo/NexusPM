import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@shared/utils/cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  leftIcon?: ReactNode;
}

export function Input({ label, error, leftIcon, className, id, ...props }: InputProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {label ? (
        <label htmlFor={id} className="text-xs font-medium text-text-secondary">
          {label}
        </label>
      ) : null}
      <div className="relative flex items-center">
        {leftIcon ? (
          <span className="pointer-events-none absolute left-3 text-text-muted">{leftIcon}</span>
        ) : null}
        <input
          id={id}
          className={cn(
            "h-9 w-full rounded-lg border border-border-default bg-bg-primary px-3 text-sm text-text-primary",
            "placeholder:text-text-muted transition-colors",
            "focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20",
            "disabled:opacity-50",
            leftIcon && "pl-9",
            error && "border-status-danger focus:border-status-danger focus:ring-status-danger/20",
            className,
          )}
          {...props}
        />
      </div>
      {error ? <p className="text-xs text-status-danger">{error}</p> : null}
    </div>
  );
}

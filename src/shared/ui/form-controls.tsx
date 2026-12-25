import type { ComponentProps, ReactNode } from "react";
import { cn } from "./cn";

const control =
  "block w-full min-h-11 rounded-md border border-input bg-surface px-3 py-2 text-base text-foreground placeholder:text-muted-foreground/80 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring aria-[invalid=true]:border-danger disabled:opacity-60";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(control, className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(control, "min-h-24", className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cn(control, "pr-8", className)} {...props}>
      {children}
    </select>
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("mb-1 block text-sm font-semibold text-foreground", className)} {...props} />;
}

/** A labelled field with its error shown beside it. */
export function Field({
  id, label, error, hint, required, children, className,
}: {
  id: string;
  label: ReactNode;
  error?: string;
  hint?: ReactNode;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <Label htmlFor={id}>
        {label}
        {required ? <span aria-hidden="true" className="text-danger"> *</span> : null}
      </Label>
      {children}
      {hint && !error ? <p id={`${id}-hint`} className="mt-1 text-sm text-muted-foreground">{hint}</p> : null}
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Checkbox({ className, ...props }: ComponentProps<"input">) {
  return <input type="checkbox" className={cn("size-5 rounded border-input accent-accent", className)} {...props} />;
}

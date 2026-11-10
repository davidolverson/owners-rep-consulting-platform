import * as React from "react";

import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[120px] w-full border border-input bg-surface px-3 py-2 text-base sm:text-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-brand-red focus-visible:ring-0 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-surface",
        className,
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";

export { Textarea };

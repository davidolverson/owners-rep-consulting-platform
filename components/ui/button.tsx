import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Permit Pulled buttons:
 * - Sharp corners (no rounding)
 * - Mono caps with letter-spacing
 * - Two variants do almost all the work: primary (red fill) and ghost (outline)
 */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap font-mono uppercase tracking-[0.12em] text-xs font-medium transition-[color,background-color,border-color,transform] duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-brand-red text-primary-foreground hover:bg-brand-red-strong border border-brand-red hover:border-brand-red-strong",
        primary:
          "bg-brand-red text-primary-foreground hover:bg-brand-red-strong border border-brand-red hover:border-brand-red-strong",
        outline:
          "bg-transparent text-foreground border border-foreground hover:bg-foreground hover:text-background",
        /** Secondary CTA on chrome / photographic heroes — white hairline, not theme foreground. */
        chrome:
          "bg-transparent text-white border border-white/35 hover:border-brand-red hover:text-brand-red",
        ghost:
          "bg-transparent text-foreground border border-transparent hover:bg-muted",
        inverted:
          "bg-foreground text-background border border-foreground hover:bg-foreground/90",
        destructive:
          "bg-brand-red text-primary-foreground border border-brand-red hover:bg-brand-red-strong",
        secondary:
          "bg-muted text-foreground border border-border hover:bg-muted",
        link: "text-brand-blue underline-offset-4 hover:underline border-0 px-0",
      },
      size: {
        default: "h-11 px-5 py-2",
        sm: "h-10 px-3 text-[11px]",
        lg: "h-14 px-7 text-sm",
        icon: "h-11 w-11 px-0 tracking-normal",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };

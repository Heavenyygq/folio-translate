import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Tactile Liquid Glass button primitives:
 * - Springy micro-lift on hover + physical press-down travel
 * - Diagonal specular light sweep on hover (CSS ::before)
 * - Radial liquid ripple originating from the exact click coordinates
 */
const buttonVariants = cva(
  "folio-btn relative inline-flex items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-full text-[13.5px] font-semibold tracking-[0.005em] transition-[background-color,border-color,color,box-shadow,transform] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lapis focus-visible:ring-offset-2 focus-visible:ring-offset-sheet disabled:pointer-events-none disabled:opacity-45 cursor-pointer select-none",
  {
    variants: {
      variant: {
        // Primary Liquid Glass Pill
        brand: "bg-lapis btn-3d-brand hover:bg-lapis-hover",
        // Solid Ink Pill
        default: "bg-ink btn-3d-ink hover:opacity-92",
        // Tonal Frosted Pill
        secondary:
          "bg-lapis-tonal text-lapis-on-tonal btn-3d-tonal hover:brightness-95",
        // Frosted Outlined Glass Pill
        outline:
          "border border-rule-strong text-ink btn-3d-outline",
        // Text button
        ghost:
          "text-ink-secondary hover:bg-linen/80 hover:text-ink hover:scale-[1.02] active:scale-[0.96] active:bg-linen",
        // Destructive Tonal
        destructive:
          "bg-vermilion-tint text-vermilion border border-vermilion-rule hover:-translate-y-0.5 hover:scale-[1.02] hover:brightness-95 hover:shadow-[0_8px_18px_-4px_rgba(158,43,32,0.28)] active:translate-y-0 active:scale-[0.955] active:shadow-none",
      },
      size: {
        default: "h-10 px-5",
        sm: "h-8 px-4 text-[13px]",
        lg: "h-11 px-6 text-[14.5px]",
        icon: "h-9 w-9 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, onPointerDown, children, ...props }, ref) => {
    const [ripples, setRipples] = React.useState<{ id: number; x: number; y: number; size: number }[]>(
      []
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
      onPointerDown?.(e);
      if (asChild || props.disabled) return;
      if (document.documentElement.getAttribute("data-motion") === "reduced") return;
      const rect = e.currentTarget.getBoundingClientRect();
      const maxDim = Math.max(rect.width, rect.height) * 2.1;
      const x = e.clientX - rect.left - maxDim / 2;
      const y = e.clientY - rect.top - maxDim / 2;
      const id = Date.now() + Math.random();
      setRipples((prev) => [...prev.slice(-2), { id, x, y, size: maxDim }]);
      window.setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== id));
      }, 520);
    };

    if (asChild) {
      return (
        <Slot
          className={cn(buttonVariants({ variant, size, className }))}
          ref={ref}
          {...props}
        >
          {children}
        </Slot>
      );
    }

    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        onPointerDown={handlePointerDown}
        {...props}
      >
        {children}
        {ripples.map((r) => (
          <span
            key={r.id}
            aria-hidden="true"
            className="folio-ripple pointer-events-none absolute rounded-full"
            style={{
              left: r.x,
              top: r.y,
              width: r.size,
              height: r.size,
            }}
          />
        ))}
      </button>
    );
  }
);
Button.displayName = "Button";

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      "flex h-10 w-full rounded-[var(--radius-control)] border border-rule-strong bg-sheet/85 px-3.5 text-[14px] text-ink placeholder:text-ink-muted/70 transition-[border-color,box-shadow,background-color] duration-150 focus:border-lapis focus:bg-sheet focus:outline-none focus:ring-2 focus:ring-lapis/25 disabled:opacity-50",
      className
    )}
    {...props}
  />
));
Input.displayName = "Input";

import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium leading-normal transition-colors whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-slate-200/80 bg-slate-100/90 text-slate-700",
        destructive: "border-rose-200/80 bg-rose-50/90 text-rose-700",
        outline: "border-slate-200 bg-white text-slate-700",
        success: "border-emerald-200/80 bg-emerald-50/90 text-emerald-800",
        warning: "border-amber-200/80 bg-amber-50/90 text-amber-800",
        info: "border-indigo-200/80 bg-indigo-50/90 text-[#22206E]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };

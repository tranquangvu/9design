import Link from "next/link";
import type { ComponentProps } from "react";
import { externalProps } from "@/lib/site";

export const BUTTON_BASE =
  "inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand [&_svg]:size-4";

export const BUTTON_VARIANTS = {
  solid: "bg-brand text-white hover:bg-brand/90",
  outline: "border border-line bg-paper text-ink hover:border-ink/40",
} as const;

/** A link styled as a button: solid brand blue for the main action, outlined for the second. */
export function ButtonLink({
  variant = "solid",
  className = "",
  ...props
}: ComponentProps<typeof Link> & { variant?: keyof typeof BUTTON_VARIANTS }) {
  return (
    <Link
      className={`${BUTTON_BASE} ${BUTTON_VARIANTS[variant]} ${className}`}
      {...externalProps(String(props.href))}
      {...props}
    />
  );
}

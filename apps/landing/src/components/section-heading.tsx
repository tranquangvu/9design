import type { ReactNode } from "react";
import { Reveal } from "./reveal";

/** The kicker, title and intro every home section opens with. */
export function SectionHeading({
  kicker,
  title,
  children,
  center = false,
}: {
  kicker: string;
  title: string;
  children?: ReactNode;
  center?: boolean;
}) {
  return (
    <Reveal className={center ? "mx-auto max-w-2xl text-center" : "max-w-2xl"}>
      <p className="text-sm font-medium text-brand">{kicker}</p>
      <h2 className="mt-3 text-4xl font-semibold tracking-[-0.03em] text-balance sm:text-5xl">{title}</h2>
      {children && <p className="mt-4 text-lg text-balance text-muted">{children}</p>}
    </Reveal>
  );
}

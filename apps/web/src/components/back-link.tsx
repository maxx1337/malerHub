import Link from "next/link";
import type { ComponentProps } from "react";

/** Zurück-Link über der Überschrift: Ziel steht im Text, Touch-Ziel 48 px. */
export function BackLink({ children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      className="-ml-2 flex min-h-12 w-fit items-center gap-1 rounded-xl px-2 text-lg font-semibold text-accent hover:bg-accent-subtle focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        className="size-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
      >
        <path d="M15 5l-7 7 7 7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {children}
    </Link>
  );
}

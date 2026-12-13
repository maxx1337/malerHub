import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Große Touch-Ziele (mind. 56 px hoch), gut lesbar auf der Baustelle. */
const base =
  "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl px-5 text-lg font-semibold " +
  "transition-colors focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-sky-700 " +
  "disabled:cursor-not-allowed disabled:opacity-60";

const variants = {
  primary: "bg-sky-800 text-white hover:bg-sky-900 active:bg-sky-950",
  secondary: "border-2 border-neutral-300 bg-white text-neutral-900 hover:bg-neutral-100",
  danger: "border-2 border-red-300 bg-white text-red-800 hover:bg-red-50",
} as const;

export function Button({
  variant = "primary",
  className,
  ...props
}: ComponentProps<"button"> & { variant?: keyof typeof variants }) {
  return <button type="button" className={cn(base, variants[variant], className)} {...props} />;
}

export function LinkButton({
  variant = "primary",
  className,
  ...props
}: ComponentProps<"a"> & { variant?: keyof typeof variants }) {
  return <a className={cn(base, variants[variant], className)} {...props} />;
}

export function Page({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 py-8">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {children}
    </main>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "error" | "success";
  children: React.ReactNode;
}) {
  const tones = {
    info: "border-sky-200 bg-sky-50 text-sky-950",
    error: "border-red-200 bg-red-50 text-red-900",
    success: "border-green-200 bg-green-50 text-green-900",
  };
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cn("rounded-xl border-2 p-4", tones[tone])}>
      {children}
    </div>
  );
}

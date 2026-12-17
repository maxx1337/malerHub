"use client";
import { Monitor, Moon, Sun } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { THEME_LABEL, THEMES, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { setThemeAction } from "./actions";

const ICONS = { system: Monitor, light: Sun, dark: Moon } as const;

/** Hell, Dunkel oder wie das System. Wirkt sofort, gespeichert pro Gerät. */
export function ThemePicker({ initial }: { initial: Theme }) {
  const router = useRouter();
  const [theme, setTheme] = useState(initial);
  const [, startTransition] = useTransition();

  function choose(next: Theme) {
    setTheme(next);
    if (next === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = next;
    startTransition(async () => {
      await setThemeAction(next);
      // Farbe der Statusleiste (Viewport) neu vom Server, spätestens beim nächsten Laden.
      router.refresh();
    });
  }

  return (
    <fieldset className="grid grid-cols-3 gap-2">
      <legend className="sr-only">Darstellung</legend>
      {THEMES.map((value) => {
        const Icon = ICONS[value];
        const checked = theme === value;
        return (
          <label
            key={value}
            className={cn(
              "flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 px-2 text-center text-base font-semibold has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
              checked
                ? "border-accent bg-accent-subtle text-accent"
                : "border-line-strong hover:bg-surface-2",
            )}
          >
            <input
              type="radio"
              name="theme"
              value={value}
              checked={checked}
              onChange={() => choose(value)}
              className="sr-only"
            />
            <Icon aria-hidden="true" className="size-6" />
            {THEME_LABEL[value]}
          </label>
        );
      })}
    </fieldset>
  );
}

"use client";
import { Button, LinkButton } from "@/components/ui";

/**
 * Unerwarteter Fehler beim Laden einer Seite. Ohne Fehlertext (kann Daten enthalten), mit Weg
 * zurück. Bewusst ohne `Page`, weil die Seitenleiste Serverdaten liest.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 py-8">
      <h1 className="text-3xl font-bold tracking-tight">Das hat nicht geklappt</h1>
      <p className="text-lg">
        Die Seite konnte nicht geladen werden. Vielleicht ist die Verbindung weg, oder die Seite ist nur für
        das Büro. Versuchen Sie es noch einmal oder gehen Sie zur Startseite.
      </p>
      <Button onClick={reset}>Erneut versuchen</Button>
      <LinkButton href="/" variant="secondary">
        Zur Startseite
      </LinkButton>
    </main>
  );
}

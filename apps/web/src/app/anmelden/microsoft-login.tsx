"use client";
import { useEffect, useId, useState } from "react";
import { Button, Notice } from "@/components/ui";

const STORAGE_KEY = "malerhub.betrieb";

/**
 * Anmeldung mit Microsoft (Entra) – nur für Betriebe, die das eingerichtet
 * haben (meist Büro/Geschäftsführung). Das Betriebskürzel kommt aus dem Link
 * des Büros (`?betrieb=…`) oder wird auf diesem Gerät gemerkt.
 */
export function MicrosoftLogin({ initialTenantSlug }: { initialTenantSlug?: string }) {
  const inputId = useId();
  const [tenantSlug, setTenantSlug] = useState(initialTenantSlug ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialTenantSlug) return;
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved) setTenantSlug(saved);
  }, [initialTenantSlug]);

  async function signIn(event: React.FormEvent) {
    event.preventDefault();
    const value = tenantSlug.trim().toLowerCase();
    if (!value) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/entra/start", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tenantSlug: value }),
      });
      const data = (await res.json().catch(() => null)) as { url?: string } | null;
      if (!res.ok || !data?.url) {
        setError(
          res.status === 429
            ? "Zu viele Versuche. Bitte kurz warten."
            : "Für diesen Betrieb ist keine Microsoft-Anmeldung eingerichtet. Bitte Kürzel prüfen.",
        );
        setBusy(false);
        return;
      }
      window.localStorage.setItem(STORAGE_KEY, value);
      window.location.assign(data.url);
    } catch {
      setError("Keine Verbindung. Bitte später noch einmal versuchen.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={signIn} className="flex flex-col gap-3">
      <label htmlFor={inputId} className="text-base font-semibold">
        Betrieb (Kürzel)
      </label>
      <input
        id={inputId}
        name="betrieb"
        value={tenantSlug}
        onChange={(e) => setTenantSlug(e.target.value)}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        required
        maxLength={100}
        className="min-h-14 rounded-xl border border-line-strong bg-surface px-4 text-lg"
      />
      <Button type="submit" variant="secondary" busy={busy} disabled={!tenantSlug.trim()}>
        {busy ? "Weiter zu Microsoft …" : "Mit Microsoft anmelden"}
      </Button>
      {error && <Notice tone="error">{error}</Notice>}
    </form>
  );
}

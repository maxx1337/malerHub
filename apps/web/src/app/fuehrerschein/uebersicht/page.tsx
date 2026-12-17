import { redirect } from "next/navigation";

/** Alte Adresse der Fahrerliste (Lesezeichen): die Liste steht jetzt direkt unter /fuehrerschein. */
export default async function OverviewRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) {
    if (typeof v === "string") q.set(k, v);
  }
  const qs = q.toString();
  redirect(`/fuehrerschein${qs ? `?${qs}` : ""}`);
}

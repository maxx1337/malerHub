import { expect, test } from "./fixtures";

/**
 * Das Limit der Einladungs-Anmeldung (10 Aufrufe je 5 Minuten und IP) bleibt aktiv. Jeder Test und
 * jeder weitere Kontext hat über `./fixtures` eine eigene Test-IP, ein anderer Kontext ist vom
 * Limit also nicht betroffen. Ein ungültiges Token reicht: Das Limit greift vor der Token-Prüfung.
 */
const START = "/api/auth/invite/start";
const body = { data: { token: "ungueltig" } };

test("Rate Limit: 11. Aufruf je IP wird begrenzt, anderer Kontext bleibt frei", async ({
  request,
  newContext,
  baseURL,
}) => {
  for (let i = 1; i <= 10; i++) {
    const res = await request.post(START, body);
    expect(res.status(), `Aufruf ${i}`).toBe(400);
  }
  const limited = await request.post(START, body);
  expect(limited.status()).toBe(429);

  // Anderer Kontext mit eigener IP: nicht begrenzt.
  const other = await newContext({ baseURL: baseURL ?? "" });
  const free = await other.request.post(START, body);
  expect(free.status()).toBe(400);
});

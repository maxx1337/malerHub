import { currentPhone, expect, test } from "./fixtures";
import { hydrated, signIn } from "./helpers";

/**
 * Spracheingabe (ADR 0039) mit simuliertem Mikrofon (nur Chromium). Der Server hat im E2E einen
 * unerreichbaren Dienst: Erst kommt der Fehlerfall, dann beantwortet der Browser-Test die Anfrage selbst.
 */
test("Spracheingabe: aufnehmen, Fehler, erneut senden, Text steht im Feld", { tag: "@kamera" }, async ({
  newContext,
  baseURL,
}) => {
  const base = baseURL ?? "";
  const context = await newContext({ ...currentPhone(), baseURL: base });
  await context.grantPermissions(["microphone"]);
  const page = await context.newPage();
  await signIn(context, page, "aworker1@example.test", base);
  await page.goto("/meldungen");
  await hydrated(page);

  const field = page.getByLabel("Was ist los?");
  const send = page.getByRole("button", { name: "Meldung abschicken" });
  await field.fill("Im Flur");
  await page.getByRole("button", { name: "Sprechen" }).click();
  await page.getByRole("button", { name: "Erlauben" }).click();
  await expect(page.getByText("Ich höre zu …")).toBeVisible();
  await expect(send).toBeDisabled();
  await expect(page.getByRole("timer")).toHaveText("0:01");
  await page.getByRole("button", { name: "Fertig" }).click();
  await expect(page.getByText("Text konnte nicht erstellt werden.")).toBeVisible();

  await page.route("**/api/meldungen/sprache", (route) =>
    route.fulfill({ json: { text: "fehlt weiße Farbe." } }),
  );
  await page.getByRole("button", { name: "Erneut senden" }).click();
  await expect(field).toHaveValue("Im Flur fehlt weiße Farbe.");
  await expect(page.getByText("Text eingefügt.")).toBeVisible();
  await expect(send).toBeEnabled();

  await context.setOffline(true);
  await expect(page.getByText("Sprechen geht nur mit Netz.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sprechen" })).toBeDisabled();
});

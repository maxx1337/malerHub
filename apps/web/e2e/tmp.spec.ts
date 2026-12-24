import { type Page, test } from "./fixtures";
import { signInWithSession } from "./helpers";

const V = {
  android: { width: 412, height: 915 },
  iphone: { width: 390, height: 844 },
  desktop: { width: 1280, height: 800 },
};
const T = "00000000-0000-4000-8000-0000000";
const T0 = `${T}11000`,

  T2 = `${T}11002`;
async function shots(page: Page, who: string, paths: [string, string][]) {
  for (const [name, path] of paths) {
    await page.goto(path);
    await page.waitForTimeout(300);
    for (const [v, size] of Object.entries(V)) {
      await page.setViewportSize(size);
      await page.waitForTimeout(150);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) console.log("ÜBERLAUF", name, v, over);
      await page.screenshot({ path: `/tmp/shots/${who}-${name}-${v}.png`, fullPage: true });
    }
  }
}
test.use({ deviceScaleFactor: 1, isMobile: false });
test("s", async ({ newContext, baseURL }) => {
  test.setTimeout(200000);
  const mk = async (m: string) => {
    const c = await newContext({ baseURL, isMobile: false, hasTouch: true });
    const p = await c.newPage();
    await signInWithSession(c, p, m, baseURL ?? "");
    return p;
  };
  const o = await mk("aoffice@example.test");
  await shots(o, "buero", [
    ["meine", "/unterweisungen"],
    ["uebersicht", "/unterweisungen/uebersicht"],
    ["gespraech", "/unterweisungen/gespraech"],
    ["rueckfragen", "/unterweisungen/rueckfragen"],
    ["nachweise", "/unterweisungen/nachweise"], ["themen", "/unterweisungen/themen"],
    ["neu", "/unterweisungen/themen/neu"],
    ["thema", `/unterweisungen/themen/${T0}`],
    ["entwurf", `/unterweisungen/themen/${T2}`],
    ["personen", `/unterweisungen/themen/${T0}/personen`],
  ]);
  const w = await mk("aworker1@example.test");
  await shots(w, "bau", [
    ["meine", "/unterweisungen"],
    ["lernen", `/unterweisungen/${T0}`],
    ["heute", "/"],
  ]);
});

import { test, expect } from "@playwright/test";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
import { databaseOptions } from "../../src/lib/database-options";

test("event ribbon flows, pauses, remains accessible and opens the correct event", async ({ page }, info) => {
  test.skip(!["tpa_onboarding_test_", "tpa_usability_test_"].some(prefix => process.env.TPA_DATABASE_NAME?.startsWith(prefix)), "Requires disposable database");
  const db = new Pool(databaseOptions()), actor = randomUUID(), event = randomUUID();
  try {
    await db.query('INSERT INTO public."user"(id,name,email,"emailVerified") VALUES($1,\'Ribbon fixture\',$2,true)', [actor, actor + "@example.invalid"]);
    await db.query("INSERT INTO tpa.events(id,title,description,location,starts_at,ends_at,capacity,status,visibility,updated_by,speakers,organiser) VALUES($1,'Ribbon acceptance event','Synthetic event details','Synthetic Kolkata venue',now()+interval '10 minutes',now()+interval '70 minutes',10,'published','public',$2,$3,'CA CP Study Circle')", [event, actor, JSON.stringify([{ name: "Synthetic speaker", credentials: "CA" }])]);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto("/");
    const ribbon = page.getByRole("complementary", { name: "Upcoming event", exact: true });
    const track = ribbon.locator('[class*="track"]');
    await expect(ribbon.locator('[class*="copy"]').first()).toContainText("Ribbon acceptance event");
    await expect(ribbon.locator('[class*="copy"]').first()).toContainText("Tollygunge CA CPE Study Circle of EIRC of ICAI");
    await expect(ribbon.getByRole("button")).toHaveCount(0);
    await page.mouse.move(0, 0);
    const initial = await track.evaluate(el => getComputedStyle(el).transform);
    await expect.poll(() => track.evaluate(el => getComputedStyle(el).transform)).not.toBe(initial);
    if (!info.project.use.isMobile) {
      await ribbon.hover();
      await expect(track).toHaveCSS("animation-play-state", "paused");
    }
    const link = ribbon.getByRole("link", { name: /View event/ });
    await link.focus();
    await expect(track).toHaveCSS("animation-play-state", "paused");
    await page.keyboard.press("Escape");
    await expect(track).toHaveCSS("animation-name", "none");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(track).toHaveCSS("animation-name", "none");
    await expect(ribbon.locator('[aria-hidden="true"][class*="copy"]')).toBeHidden();
    expect((await ribbon.locator('[class*="copy"]').first().boundingBox())!.x).toBeGreaterThanOrEqual(16);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await ribbon.screenshot({ path: info.outputPath("ribbon.png") });
    await link.click();
    const preview = page.getByRole("dialog", { name: "Ribbon acceptance event", exact: true });
    await expect(preview).toBeVisible();
    await expect(preview).toContainText("Synthetic Kolkata venue");
    await preview.getByRole("link", { name: "Register now", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/events/${event}$`));
    await expect(page).toHaveTitle(/Ribbon acceptance event/);
    await expect(page.getByRole("region", { name: "Event summary", exact: true })).toContainText("Synthetic Kolkata venue");
    // Presentation branding must not alter the stored organiser/payment owner.
    expect((await db.query("SELECT organiser FROM tpa.events WHERE id=$1", [event])).rows[0].organiser).toBe("CA CP Study Circle");
  } finally {
    await db.query("DELETE FROM tpa.events WHERE id=$1", [event]);
    await db.query('DELETE FROM public."user" WHERE id=$1', [actor]);
    await db.end();
  }
});

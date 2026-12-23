import { test, expect } from "@playwright/test";

test.use({
  launchOptions: {
    executablePath: process.env.TPA_BROWSER_EXECUTABLE || undefined,
  },
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`Admin badge stays opaque while its menu opens in ${colorScheme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
    await page.goto("/preview/admin");
    await page.getByRole("button", { name: "Account menu", exact: true }).click();
    const menu = page.getByRole("dialog", { name: "Account settings", exact: true });
    await expect(menu.getByText("Admin", { exact: true })).toBeVisible();
    const opacities = await menu.evaluate(async (element) => {
      const values = [];
      for (let frame = 0; frame < 12; frame++) {
        values.push(Number(getComputedStyle(element).opacity));
        await new Promise(requestAnimationFrame);
      }
      return values;
    });
    expect(opacities).toEqual(Array(12).fill(1));
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(menu).toHaveCSS("animation-name", "none");
  });
}

for (const mode of ["light", "dark"] as const) {
  for (const width of [320, 768, 1440]) {
    test(`Association palette ${mode} keeps portal roles and fits ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto("/preview/admin");
      const portal = page.locator(".staff-shell");
      await expect(portal).toBeVisible();
      await page.evaluate((value) => {
        document.documentElement.dataset.colorMode = value;
      }, mode);
      await page.evaluate(() => document.fonts.ready);
      const colors = await portal.evaluate((element) => {
        const style = getComputedStyle(element);
        return Object.fromEntries(["--paper", "--surface", "--action-bg", "--secondary-bg"]
          .map((name) => [name, style.getPropertyValue(name).trim()]));
      });
      expect(colors).toEqual({
        "--paper": mode === "light" ? "#edf1ee" : "#101f2a",
        "--surface": mode === "light" ? "#fff" : "#192c38",
        "--action-bg": "#17364e",
        "--secondary-bg": mode === "light" ? "#e3ebe9" : "#2a4578",
      });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      const active = page.getByRole("navigation", { name: "Staff navigation", exact: true }).locator('a[aria-current="page"]');
      await expect(active).toHaveCSS("background-color", "rgb(50, 75, 85)");
      const ratios = await page.locator('.executive-dashboard [aria-label="Executive measures"] button > strong, .executive-dashboard section > div > div > h3').evaluateAll((elements) => {
        function luminance(color: string) {
          const rgb = color.match(/[\d.]+/g)!.slice(0, 3).map(Number).map((v) => {
            const c = v / 255;
            return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
          });
          return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
        }
        return elements.map((element) => {
          const text = element.querySelector(".metric-label") || element;
          let surface: Element | null = text;
          while (surface && getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)") surface = surface.parentElement;
          const a = luminance(getComputedStyle(text).color);
          const b = luminance(getComputedStyle(surface!).backgroundColor);
          return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        });
      });
      expect(ratios.length).toBeGreaterThan(0);
      for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
    });
  }
}

import { test, expect } from "@playwright/test";

const pages = [
  "/",
  "/about",
  "/governance",
  "/membership",
  "/events",
  "/resources",
  "/contact",
  "/privacy",
];

test("public pages have a responsive footer and no page sidebar", async ({
  page,
}, info) => {
  for (const path of pages) {
    await page.goto(path);
    const footer = page.locator("footer.footer-complete");
    await expect(footer.locator(".footer-group h2")).toHaveText([
      "Association",
      "Explore",
      "Connect",
    ]);
    await expect(footer.locator(".footer-group a")).toHaveCount(12);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      path,
    ).toBe(true);
    const positions = await footer
      .locator(".footer-group")
      .evaluateAll((nodes) =>
        nodes.map((el) => ({
          x: el.getBoundingClientRect().x,
          y: el.getBoundingClientRect().y,
        })),
      );
    expect(positions[1].x).toBeGreaterThan(positions[0].x);
    expect(Math.abs(positions[1].y - positions[0].y)).toBeLessThan(2);
    if (page.viewportSize()!.width > 600)
      expect(positions[2].x).toBeGreaterThan(positions[1].x);
    await expect(page.getByRole("navigation", { name: "On this page", exact: true })).toHaveCount(0);
    if (path !== "/") {
      const heading = await page.locator("main .page-heading").boundingBox();
      const content = await page.locator("main .public-content-layout > .content-page").boundingBox();
      expect(heading).not.toBeNull();
      expect(content).not.toBeNull();
      expect(content!.x).toBeCloseTo(heading!.x, 0);
      expect(content!.width).toBeCloseTo(heading!.width, 0);
    }
    if (path === "/contact") {
      await page.getByRole("link", { name: "Send an inquiry", exact: false }).click();
      await expect(page).toHaveURL(/\/contact#section-3$/);
      await expect(page.locator("#section-3")).toBeInViewport();
    }
    await footer.screenshot({
      path: info.outputPath(`${path.slice(1) || "home"}-footer.png`),
    });
  }
});

test("public navigation supports keyboard dismissal and destination selection", async ({ page }) => {
  await page.goto("/governance");
  if (page.viewportSize()!.width > 1100) {
    const nav = page.getByRole("navigation", { name: "Primary", exact: true });
    const link = nav.getByRole("link", { name: "Media", exact: true });
    await link.focus();
    await expect(link).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/resources$/);
    return;
  }
  const menu = page.locator(".mobile-nav");
  const trigger = menu.locator(":scope > summary");
  await trigger.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(menu).not.toHaveAttribute("open", "");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(menu).toHaveAttribute("open", "");
  await page.mouse.click(5, 5);
  await expect(menu).not.toHaveAttribute("open", "");
  await trigger.click();
  await menu.getByRole("link", { name: "Media", exact: true }).click();
  await expect(page).toHaveURL(/\/resources$/);
  await expect(menu).not.toHaveAttribute("open", "");
});

test("320px menu stays within the viewport and closes after navigation", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/governance");
  await page.locator(".mobile-nav > summary").click();
  const nav = page.getByRole("navigation", { name: "Mobile", exact: true });
  await expect(nav).toBeVisible();
  const rect = await nav.boundingBox();
  expect(rect).not.toBeNull();
  expect(rect!.x).toBeGreaterThanOrEqual(0);
  expect(rect!.x + rect!.width).toBeLessThanOrEqual(321);
  expect(rect!.y + rect!.height).toBeLessThanOrEqual(568);
  await nav.getByRole("link", { name: "Media", exact: true }).click();
  await expect(page).toHaveURL(/\/resources$/);
  await expect(page.locator(".mobile-nav")).not.toHaveAttribute("open", "");
});

test("contact optional details remain usable and inquiry failure preserves input", async ({
  page,
}) => {
  await page.goto("/contact");
  const form = page.locator("form.public-inquiry");
  await expect(form.locator(".inquiry-additional")).not.toHaveAttribute(
    "open",
    "",
  );
  await form
    .getByLabel("Full name", { exact: true })
    .fill("Synthetic Design Review");
  await form
    .getByLabel("Email address", { exact: true })
    .fill("design-review@example.invalid");
  await form
    .getByLabel("How can we help?", { exact: true })
    .fill("This is a synthetic interface check only.");
  await form.getByRole("checkbox").check();
  await form.locator(".inquiry-additional > summary").click();
  await form
    .getByLabel("Subject (optional)", { exact: true })
    .fill("Synthetic layout check");
  await page.route("**/api/inquiries", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Please try again later." }),
    }),
  );
  await form.getByRole("button", { name: "Send inquiry", exact: true }).click();
  await expect(form.getByRole("status")).toContainText(
    "temporarily unavailable",
  );
  await expect(form.getByLabel("Email address", { exact: true })).toHaveValue(
    "design-review@example.invalid",
  );
  await expect(
    form.getByRole("button", { name: "Send inquiry", exact: true }),
  ).toBeEnabled();
});

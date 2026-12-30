import { switchLedgerBook } from "./test-finance-ui.mts";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import type { Pool } from "pg";
import { ledgerOverviewMoney } from "../src/domain/ledger-overview.ts";

// Runs only inside the owner-checked disposable three-database harness.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = Record<string, any>;
export async function financeDashboardAcceptance({
  request,
  browser,
  base,
  db,
  financePools,
  users,
  cookies,
  output,
  pass,
}: {
  request: (
    path: string,
    body?: object,
    actor?: number,
    status?: number,
  ) => Promise<Data>;
  browser: Browser;
  base: string;
  db: Pool;
  financePools: Record<string, { pool: Pool }>;
  users: string[];
  cookies: string[];
  output: string;
  pass: (message: string) => void;
}) {
  assert.equal(new URL(base).hostname, "127.0.0.1");
  assert.match(
    String((await db.query("SELECT current_database() AS name")).rows[0].name),
    /^tpa_acceptance_books_[a-f0-9]+$/,
  );
  const endpoint = (book: string, part: string, dates = "") =>
    `/api/staff/ledger/${part}?book=${book}${dates}`;
  const day = "&from=2027-02-12&to=2027-02-12";
  const screen = (book: string, dates = true) =>
    `${base}/admin/workspaces/payments?book=${book}&ledgerView=Overview${dates ? "&ledgerFrom=2027-02-12&ledgerTo=2027-02-12" : ""}`;
  for (const book of ["association", "study-circle"]) {
    for (const dates of [
      "&from=2026-12-01&to=2026-12-31",
      "&from=2028-01-01&to=2028-12-31",
      day,
    ]) {
      const overview = await request(endpoint(book, "overview", dates));
      const report = await request(endpoint(book, "reports", dates));
      assert.deepEqual(overview.totals, report.totals);
      assert.equal(overview.closedPeriod, report.closedPeriod);
      assert.ok(overview.sources, "Website bridge query must actually succeed");
      assert.equal(overview.book, book);
    }
    const operator = await request(endpoint(book, "overview"), undefined, 2);
    assert.equal(operator.permissions.review, false);
    assert.equal(operator.queue.review, 0);
    assert.equal(operator.queue.approved, 0);
  }
  pass(
    "Both overview APIs reconcile exactly with live and closed-period reports; operational bridge reads succeed and role counts respect permissions",
  );

  const password = "Slice1!" + randomBytes(16).toString("hex");
  const hashed = await hashPassword(password);
  for (const index of [0, 1])
    await db.query(
      `INSERT INTO public."account"(id,"accountId","providerId","userId",password,"updatedAt") VALUES($1,$2,'credential',$2,$3,now())`,
      [randomUUID(), users[index], hashed],
    );
  async function signedIn(index: number) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    await page.goto(base + "/login?portal=admin");
    await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
    await page
      .getByLabel("Email", { exact: true })
      .fill(`ledger-${index}@example.invalid`);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.waitForURL((url) => url.pathname === "/admin");
    return { context, page };
  }
  const preparer = await signedIn(0);
  const reviewer = await signedIn(1);
  pass(
    "Two independent actors sign in through the real admin login from fresh signed-out browser contexts",
  );
  const errors: string[] = [];
  for (const p of [preparer.page, reviewer.page])
    p.on("pageerror", (error) => errors.push(error.message));
  const overview = (p: Page) =>
    p.getByRole("region", { name: "Book finance overview", exact: true });
  const metric = (p: Page, name: string) => p.getByTestId(name);
  const figures = ledgerOverviewMoney;
  async function readOverview(p: Page, book: string) {
    await p.goto(screen(book));
    await expect(overview(p)).toBeVisible();
    const setup = p
      .getByRole("region", { name: "Book readiness" })
      .locator("details");
    if (!(await setup.evaluate((el) => (el as HTMLDetailsElement).open)))
      await setup.locator("summary").click();
    await expect(p.getByTestId("active-finance-book")).toHaveAttribute(
      "data-book",
      book,
    );
  }

  const allAccounts: Record<string, Record<string, string>> = {};
  for (const [book, income] of [
    ["association", 12875000],
    ["study-circle", 6150000],
  ] as const) {
    const accounts: Record<string, string> = {};
    for (const kind of ["asset", "income", "expense"]) {
      const saved = await request(endpoint(book, "accounts"), {
        action: "save",
        version: 0,
        code: `S1-${kind}`,
        name: `Synthetic Slice 1 ${kind}`,
        class: kind,
        groupName: "Slice 1 acceptance",
        tags: ["slice1"],
        details: {},
      });
      await request(endpoint(book, "accounts"), {
        action: "submit",
        id: saved.id,
        version: 1,
      });
      await request(
        endpoint(book, "accounts"),
        { action: "approve", id: saved.id, version: 2 },
        1,
      );
      accounts[kind] = saved.id;
    }
    allAccounts[book] = accounts;
    const narration = `Synthetic Slice 1 income ${book}`;
    const before = await request(endpoint(book, "overview", day));
    const saved = await request(
      endpoint(book, "vouchers"),
      {
        action: "save",
        version: 0,
        entryDate: "2027-02-12",
        narration,
        voucher: {
          kind: "journal",
          lines: [
            {
              accountId: accounts.asset,
              debitPaise: income,
              creditPaise: 0,
              memo: "Synthetic bank",
            },
            {
              accountId: accounts.income,
              debitPaise: 0,
              creditPaise: income,
              memo: "Synthetic income",
            },
          ],
          rounding: "none",
          roundingAccountId: "",
        },
      },
      2,
    );
    await request(
      endpoint(book, "vouchers"),
      { action: "submit", id: saved.id, version: 1 },
      2,
    );
    await request(
      endpoint(book, "vouchers"),
      { action: "approve", id: saved.id, version: 2 },
      2,
      403,
    );
    assert.deepEqual(
      (await request(endpoint(book, "overview", day))).totals,
      before.totals,
      "Unposted journal must not affect figures",
    );
    await readOverview(reviewer.page, book);
    await reviewer.page
      .getByRole("complementary", { name: "Your finance work" })
      .getByRole("button")
      .filter({ hasText: "Needs review" })
      .click();
    const article = reviewer.page
      .getByRole("region", { name: "Pending vouchers", exact: true })
      .locator("article")
      .filter({ hasText: narration });
    await article
      .getByRole("button", { name: "Approve voucher", exact: true })
      .click();
    await expect(article).toHaveCount(0);
    await readOverview(reviewer.page, book);
    await reviewer.page
      .getByRole("complementary", { name: "Your finance work" })
      .getByRole("button")
      .filter({ hasText: "Ready to post" })
      .click();
    const posting = reviewer.page
      .getByRole("region", { name: "Daybook", exact: true })
      .locator("article")
      .filter({ hasText: narration });
    await posting
      .getByRole("button", { name: "Post voucher", exact: true })
      .click();
    await expect(posting).toHaveCount(0);
    await readOverview(reviewer.page, book);
    const after = await request(endpoint(book, "overview", day));
    assert.equal(
      BigInt(after.totals.incomePaise) - BigInt(before.totals.incomePaise),
      BigInt(income),
    );
    assert.deepEqual(
      after.totals,
      (await request(endpoint(book, "reports", day))).totals,
    );
    await expect(metric(reviewer.page, "posted-income")).toHaveText(
      figures(after.totals.incomePaise),
    );
    await reviewer.page
      .getByRole("button", { name: "Show data table", exact: true })
      .click();
    await expect(
      reviewer.page.getByRole("region", { name: "Monthly activity data" }),
    ).toContainText(figures(after.totals.incomePaise));
    await reviewer.page.reload();
    await expect(metric(reviewer.page, "posted-income")).toHaveText(
      figures(after.totals.incomePaise),
    );
    await reviewer.page
      .getByRole("region", { name: "Recent posted entries", exact: true })
      .getByRole("button")
      .filter({ hasText: /JV\// })
      .first()
      .click();
    await expect(
      reviewer.page.getByRole("region", { name: "Daybook", exact: true }),
    ).toContainText(narration);

    // Start on a readiness action, save/submit a dated proposal, review as another actor, then reconcile persistence.
    await readOverview(preparer.page, book);
    await preparer.page
      .getByRole("region", { name: "Book readiness", exact: true })
      .getByRole("button")
      .filter({ hasText: "Company identity" })
      .click();
    const setup = preparer.page.getByRole("region", {
      name: "Book settings",
      exact: true,
    });
    await setup
      .getByRole("button", { name: "New dated version", exact: true })
      .click();
    await setup
      .getByLabel("Effective from", { exact: true })
      .fill("2029-01-01");
    await setup
      .getByLabel("Company / organisation name", { exact: true })
      .fill(`Synthetic Slice 1 ${book}`);
    await setup
      .getByRole("button", { name: "Save configuration draft", exact: true })
      .click();
    await expect(setup).toContainText("Configuration draft saved.");
    await setup
      .getByRole("button", { name: "Submit configuration", exact: true })
      .click();
    await expect(setup).toContainText("Submitted for independent review.");
    await readOverview(reviewer.page, book);
    await reviewer.page
      .getByRole("region", { name: "Book readiness", exact: true })
      .getByRole("button")
      .filter({ hasText: "Company identity" })
      .click();
    const reviewSetup = reviewer.page.getByRole("region", {
      name: "Book settings",
      exact: true,
    });
    await reviewSetup
      .getByRole("complementary", { name: "Configuration versions" })
      .getByRole("button")
      .filter({ hasText: "2029-01-01" })
      .click();
    await reviewSetup
      .getByRole("button", { name: "Approve configuration", exact: true })
      .click();
    await expect(reviewSetup).toContainText("Configuration approved.");
    const config = await request(endpoint(book, "configuration"));
    assert.equal(
      config.configurations.find(
        (r: Data) => r.effective_from === "2029-01-01" && r.kind === "company",
      ).status,
      "approved",
    );
    pass(
      `${book}: dashboard → independent voucher review → posting → scoped figures → table → persisted drill-down; readiness → save → submit → independent approval completes in the browser`,
    );
  }

  // Rich but genuinely posted QA data, created through the same reviewed API as the books above.
  for (const book of ["association", "study-circle"])
    for (const [month, factor] of [
      [1, 1],
      [3, 3],
      [4, 2],
      [6, 4],
      [8, 3],
      [10, 5],
    ] as const) {
      const accounts = allAccounts[book],
        income = (book === "association" ? 2500000 : 1600000) * factor,
        expense = Math.floor(income * 0.44);
      const saved = await request(
        endpoint(book, "vouchers"),
        {
          action: "save",
          version: 0,
          entryDate: `2027-${String(month).padStart(2, "0")}-10`,
          narration: `Synthetic Slice 1 monthly ${book} ${month}`,
          voucher: {
            kind: "journal",
            rounding: "none",
            roundingAccountId: "",
            lines: [
              {
                accountId: accounts.asset,
                debitPaise: income - expense,
                creditPaise: 0,
                memo: "Synthetic net",
              },
              {
                accountId: accounts.expense,
                debitPaise: expense,
                creditPaise: 0,
                memo: "Synthetic expense",
              },
              {
                accountId: accounts.income,
                debitPaise: 0,
                creditPaise: income,
                memo: "Synthetic income",
              },
            ],
          },
        },
        2,
      );
      await request(
        endpoint(book, "vouchers"),
        { action: "submit", id: saved.id, version: 1 },
        2,
      );
      await request(
        endpoint(book, "vouchers"),
        { action: "approve", id: saved.id, version: 2 },
        1,
      );
      await request(
        endpoint(book, "vouchers"),
        { action: "post", id: saved.id, version: 3 },
        1,
      );
    }

  const eventIds: Record<string, string> = {};
  for (const book of ["association", "study-circle"]) {
    const eventId = randomUUID(),
      sourceId = randomUUID();
    eventIds[book] = eventId;
    await db.query(
      "INSERT INTO tpa.events(id,title,description,location,starts_at,ends_at,capacity,updated_by) VALUES($1,$2,'','',now(),now()+interval '1 hour',10,$3)",
      [eventId, `Synthetic Slice 1 event ${book}`, users[0]],
    );
    await db.query(
      "INSERT INTO tpa.finance_entries(id,event_id,kind,source,label,amount_paise,entry_date,status,created_by,reviewed_by) VALUES($1,$2,'receipt','admin',$3,45000,'2027-06-20','approved',$4,$5)",
      [
        sourceId,
        eventId,
        `Synthetic event receipt ${book}`,
        users[0],
        users[1],
      ],
    );
    const ownership = await request(endpoint(book, "sources"), {
      action: "propose",
      sourceKind: "finance_entry",
      sourceId,
      postingRequired: true,
      reason: "Synthetic slice one explicit ownership",
    });
    await request(
      endpoint(book, "sources"),
      { action: "approve", id: ownership.id, version: 2 },
      1,
    );
    const prepared = await request(endpoint(book, "sources"), {
      action: "prepare",
      id: ownership.id,
      settlementAccountId: allAccounts[book].asset,
      classificationAccountId: allAccounts[book].income,
    });
    await request(endpoint(book, "vouchers"), {
      action: "submit",
      id: prepared.id,
      version: 1,
    });
    await request(
      endpoint(book, "vouchers"),
      { action: "approve", id: prepared.id, version: 2 },
      1,
    );
    await request(
      endpoint(book, "vouchers"),
      { action: "post", id: prepared.id, version: 3 },
      1,
    );
    let summary = await request(
      endpoint(book, "overview", "&from=2027-06-01&to=2027-06-30"),
    );
    assert.equal(
      summary.events.find((e: Data) => e.id === eventId).income_paise,
      "45000",
    );
    const sibling = await request(
      endpoint(
        book === "association" ? "study-circle" : "association",
        "overview",
        "&from=2027-06-01&to=2027-06-30",
      ),
    );
    assert.ok(!sibling.events.some((e: Data) => e.id === eventId));
    const reversed = await request(endpoint(book, "vouchers"), {
      action: "reverse",
      id: prepared.id,
      version: 4,
      entryDate: "2027-06-21",
      reason: "Synthetic event cancellation",
    });
    await request(endpoint(book, "vouchers"), {
      action: "submit",
      id: reversed.id,
      version: 1,
    });
    await request(
      endpoint(book, "vouchers"),
      { action: "approve", id: reversed.id, version: 2 },
      1,
    );
    await request(
      endpoint(book, "vouchers"),
      { action: "post", id: reversed.id, version: 3 },
      1,
    );
    summary = await request(
      endpoint(book, "overview", "&from=2027-06-01&to=2027-06-30"),
    );
    assert.equal(
      summary.events.find((e: Data) => e.id === eventId).income_paise,
      "0",
    );
    assert.deepEqual(
      summary.totals,
      (
        await request(
          endpoint(book, "reports", "&from=2027-06-01&to=2027-06-30"),
        )
      ).totals,
    );
    const receipts = await financePools[book].pool.query(
      "SELECT count(*)::int AS n FROM tpa.finance_book_source_receipts WHERE source_id=$1",
      [sourceId],
    );
    assert.equal(receipts.rows[0].n, 1);
  }
  pass(
    "Each book's reviewed event source appears once; sibling ownership stays isolated and posted reversals net the event amount to zero",
  );

  const page = preparer.page;
  async function checkContrast(current: Page) {
    // Literal browser code avoids transpiler function-name helpers in the page realm.
    const failures = await current.evaluate(`(() => {
      const root=document.querySelector('[aria-label="Book finance overview"]');

        const rgb = (value) =>
          value.match(/[0-9.]+/g)?.map(Number) ?? [0, 0, 0];
        const luminance = (values) =>
          values
            .slice(0, 3)
            .map((v) => {
              const c = v / 255;
              return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            })
            .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        const contrast = (a, b) => {
          const x = luminance(a),
            y = luminance(b);
          return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
        };
        const background = (node) => {
          let current = node;
          while (current) {
            const c = rgb(getComputedStyle(current).backgroundColor);
            if (c.length === 3 || c[3] > 0) return c;
            current = current.parentElement;
          }
          return [255, 255, 255];
        };
        const result = [];
        for (const element of root.querySelectorAll(
          "h2,h3,h4,dt,dd,p,small,th,td,button,summary",
        )) {
          if (!element.getClientRects().length || !element.textContent?.trim())
            continue;
          const style = getComputedStyle(element),
            size = parseFloat(style.fontSize);
          const threshold =
            size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700)
              ? 3
              : 4.5;
          if (
            contrast(rgb(style.color), background(element)) <
            threshold - 0.02
          )
            result.push(
              element.tagName + ":" + element.textContent?.trim().slice(0, 45),
            );
        }
        for (const bar of root.querySelectorAll('[style*="height:"]'))
          if (
            bar.getBoundingClientRect().height > 0 &&
            contrast(
              rgb(getComputedStyle(bar).backgroundColor),
              background(bar.parentElement),
            ) < 2.98
          )
            result.push("Chart series contrast");
        return result;
    })()`);
    assert.deepEqual(
      failures,
      [],
      "Rendered finance contrast must meet text/series thresholds",
    );
  }
  for (const book of ["association", "study-circle"]) {
    for (const [width, height] of [
      [1440, 1000],
      [768, 1024],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.goto(
        screen(book, false) + "&ledgerFrom=2027-01-01&ledgerTo=2027-12-31",
      );
      await expect(overview(page)).toBeVisible();
      const data = await request(
        endpoint(book, "overview", "&from=2027-01-01&to=2027-12-31"),
      );
      await expect(metric(page, "posted-income")).toHaveText(
        figures(data.totals.incomePaise),
      );
      await checkContrast(page);
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `${book} overflows at ${width}`,
      );
      await page.screenshot({
        path: `${output}/slice1-${book}-light-${width}.png`,
        fullPage: true,
      });
      await page.evaluate(() => {
        document.documentElement.dataset.colorMode = "dark";
      });
      await checkContrast(page);
      await page.screenshot({
        path: `${output}/slice1-${book}-dark-${width}.png`,
        fullPage: true,
      });
      await page.evaluate(() => {
        document.documentElement.dataset.colorMode = "light";
      });
    }
  }
  pass(
    "Both populated books render at desktop, tablet and phone widths in light/dark with no document overflow and readable text/chart contrast; figures reconcile with reports",
  );

  for (const book of ["association", "study-circle"]) {
    await page.goto(
      screen(book, false) + "&ledgerFrom=2027-01-01&ledgerTo=2027-12-31",
    );
    await expect(overview(page)).toBeVisible();
    await page
      .getByRole("button", {
        name: `View source trail for Synthetic Slice 1 event ${book}`,
        exact: true,
      })
      .click();
    const sources = page.getByRole("region", {
      name: "Sources and ownership",
      exact: true,
    });
    await expect(sources).toContainText(`Synthetic event receipt ${book}`);
    await expect(
      sources.getByRole("button", { name: "Show all sources", exact: true }),
    ).toBeVisible();
    assert.equal(
      new URL(page.url()).searchParams.get("ledgerSearch"),
      eventIds[book],
    );
    await page.reload();
    await expect(sources).toContainText(`Synthetic event receipt ${book}`);
  }
  pass(
    "Each event action opens its own retained source trail and keeps book/event context after reload",
  );

  await page.setViewportSize({ width: 1440, height: 1000 });
  await readOverview(page, "association");
  await page
    .getByRole("region", { name: "Book readiness" })
    .getByRole("button")
    .filter({ hasText: "Tax policy" })
    .click();
  await expect(
    page.getByRole("button", { name: "Add TDS section", exact: true }),
  ).toBeVisible();
  await readOverview(page, "association");
  await page
    .getByRole("region", { name: "Book readiness" })
    .getByRole("button")
    .filter({ hasText: "Financial period" })
    .click();
  await expect(
    page.getByRole("region", {
      name: "Financial periods and closing",
      exact: true,
    }),
  ).toBeVisible();
  await readOverview(page, "association");
  await page.getByRole("button", { name: "New voucher", exact: true }).click();
  await page
    .getByLabel("Narration", { exact: true })
    .fill("Synthetic unsaved slice one");
  await switchLedgerBook(page, "study-circle", false);
  const discard = page.getByRole("dialog", {
    name: "Switch finance account",
  });
  await discard
    .getByRole("button", { name: "Keep current account", exact: true })
    .click();
  await expect(page.getByTestId("active-finance-book")).toHaveAttribute(
    "data-book",
    "association",
  );
  await expect(page.getByLabel("Narration", { exact: true })).toHaveValue(
    "Synthetic unsaved slice one",
  );
  await switchLedgerBook(page, "study-circle", false);
  await discard
    .getByRole("button", { name: "Discard changes and switch", exact: true })
    .click();
  await expect(page.getByTestId("active-finance-book")).toHaveAttribute(
    "data-book",
    "study-circle",
  );
  await expect(page.getByLabel("Narration", { exact: true })).toHaveValue("");
  pass(
    "Readiness links target exact Tax and Period sections; book switching retains or discards unsaved work explicitly without moving a draft across books",
  );

  // Deliberately complete an obsolete response after the user has switched book.
  await page.route("**/api/staff/ledger/overview?*", async (route) => {
    const response = await route.fetch();
    if (
      new URL(route.request().url()).searchParams.get("book") === "association"
    )
      await new Promise((resolve) => setTimeout(resolve, 700));
    await route.fulfill({ response });
  });
  await page.goto(screen("association"));
  await expect(page.getByTestId("active-finance-book")).toBeVisible();
  await switchLedgerBook(page, "study-circle");
  const study = await request(endpoint("study-circle", "overview"));
  await expect(metric(page, "posted-income")).toHaveText(
    figures(study.totals.incomePaise),
  );
  await page.waitForTimeout(1000);
  await expect(metric(page, "posted-income")).toHaveText(
    figures(study.totals.incomePaise),
  );
  await page.unroute("**/api/staff/ledger/overview?*");
  await page.route("**/api/staff/ledger/overview?*", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "Synthetic unavailable state" }),
    }),
  );
  await page.goto(screen("association"));
  await expect(
    page.getByRole("region", { name: "Finance overview unavailable" }),
  ).toBeVisible();
  await expect(metric(page, "posted-income")).toHaveCount(0);
  await page.unroute("**/api/staff/ledger/overview?*");
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(overview(page)).toBeVisible();
  pass(
    "Delayed cross-book responses cannot overwrite current figures; service failure hides amounts and Try again recovers against the real API",
  );

  const restricted = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  await restricted.addCookies([
    { name: "better-auth.session_token", value: cookies[2], url: base },
  ]);
  const operatorPage = await restricted.newPage();
  await operatorPage.goto(screen("association"));
  await expect(overview(operatorPage)).toBeVisible();
  await expect(
    operatorPage.getByRole("complementary", { name: "Your finance work" }),
  ).not.toContainText("Needs review");
  await expect(
    operatorPage.getByRole("complementary", { name: "Your finance work" }),
  ).not.toContainText("Ready to post");
  await restricted.close();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(screen("association"));
  await expect(overview(page)).toBeVisible();
  const selector = page.getByRole("button", {
    name: "Switch account",
    exact: true,
  });
  await selector.focus();
  await selector.press("Tab");
  const settings = page.getByRole("button", {
    name: "Book settings",
    exact: true,
  });
  await expect(settings).toBeFocused();
  assert.notEqual(
    await settings.evaluate((el) => getComputedStyle(el).outlineStyle),
    "none",
  );
  await settings.press("Enter");
  await expect(
    page.getByRole("region", { name: "Book settings", exact: true }),
  ).toBeVisible();
  await page.goto(screen("association"));
  await expect(overview(page)).toBeVisible();
  const summary = page
    .getByRole("region", { name: "Book readiness", exact: true })
    .locator("summary");
  await summary.focus();
  await summary.press("Enter");
  await expect(
    page
      .getByRole("region", { name: "Book readiness" })
      .getByRole("button")
      .filter({ hasText: "Company identity" }),
  ).toBeVisible();
  await summary.press("Enter");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const rectangle = await metric(page, "posted-income").evaluate((el) =>
    el.getBoundingClientRect().toJSON(),
  );
  await settings.hover();
  await page.waitForTimeout(200);
  assert.deepEqual(
    await metric(page, "posted-income").evaluate((el) =>
      el.getBoundingClientRect().toJSON(),
    ),
    rectangle,
    "Feedback must not move financial reading surfaces",
  );
  assert.ok(
    (await settings.evaluate((el) => getComputedStyle(el).transitionDuration))
      .split(",")
      .some((value) => parseFloat(value) > 0),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.ok(
    (await settings.evaluate((el) => getComputedStyle(el).transitionDuration))
      .split(",")
      .every((value) => parseFloat(value) === 0),
  );
  await page.route("**/api/staff/ledger/status", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        configured: false,
        canEnter: true,
        canPrepare: true,
        legacyAvailable: false,
      }),
    }),
  );
  await page.goto(screen("association"));
  await expect(
    page.getByRole("region", { name: "Choose finance books", exact: true }),
  ).toContainText("not configured");
  await expect(metric(page, "posted-income")).toHaveCount(0);
  await page.unroute("**/api/staff/ledger/status");
  pass(
    "Keyboard focus and Enter operate settings/readiness; normal feedback leaves figures stationary, reduced motion disables transitions, and unconfigured books never display a zero balance",
  );
  assert.deepEqual(errors, []);
  await preparer.context.close();
  await reviewer.context.close();
  pass(
    "Operator browser exposes prepare work without reviewer/poster controls; no browser runtime errors in the slice journeys",
  );
}

import assert from "node:assert/strict";
import { expect, type Page } from "@playwright/test";
import type { financeDashboardAcceptance } from "./test-finance-dashboard.mts";

export async function financeGstAcceptance({
  request,
  browser,
  base,
  financePools,
  cookies,
  pass,
}: Parameters<typeof financeDashboardAcceptance>[0]) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  const reviewerContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  await context.addCookies([
    { name: "better-auth.session_token", value: cookies[0], url: base },
  ]);
  await reviewerContext.addCookies([
    { name: "better-auth.session_token", value: cookies[1], url: base },
  ]);
  const page = await context.newPage(),
    reviewer = await reviewerContext.newPage(),
    errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  reviewer.on("pageerror", (error) => errors.push(error.message));
  async function choose(p: Page, label: string, name: string) {
    await p.getByRole("combobox", { name: label, exact: true }).fill(name);
    await p.getByRole("option").filter({ hasText: name }).click();
  }
  for (const book of ["association", "study-circle"]) {
    const api = (part: string) => `/api/staff/ledger/${part}?book=${book}`;
    const policy = await request(api("configuration"), {
      action: "save",
      version: 0,
      kind: "tds",
      effectiveFrom: "2027-03-01",
      payload: {
        enabled: false,
        sections: [],
        gstApplicable: true,
        cgstRateBps: 900,
        sgstRateBps: 900,
        igstRateBps: 1800,
        voucherGstRates: "5,12",
        requireGstSupply: true,
      },
    });
    await request(api("configuration"), {
      action: "submit",
      id: policy.id,
      version: 1,
    });
    await request(
      api("configuration"),
      { action: "approve", id: policy.id, version: 2 },
      1,
    );
    const narration = `Synthetic mixed-rate supply ${book}`;
    await page.goto(
      `${base}/admin/workspaces/payments?book=${book}&ledgerView=Vouchers&ledgerArea=Entry`,
    );
    const composer = page.getByRole("region", {
      name: "Book voucher preparation",
      exact: true,
    });
    await composer
      .getByLabel("Voucher date", { exact: true })
      .fill("2027-03-15");
    await composer.getByLabel("Narration", { exact: true }).fill(narration);
    await choose(
      page,
      "Vendor / cash / bank search",
      "Synthetic Slice 1 asset",
    );
    await choose(page, "Item ledger 1", "Synthetic Slice 1 expense");
    await composer
      .getByLabel("Description 1", { exact: true })
      .fill("Synthetic 5 percent item");
    await composer.getByLabel("Amount INR 1", { exact: true }).fill("100");
    await composer.getByLabel(/^Include GST components/).selectOption("split");
    await composer.getByLabel(/^Input GST treatment/).selectOption("true");
    await composer.getByLabel("GST % 1", { exact: true }).fill("5");
    await composer
      .getByRole("button", { name: "Add item", exact: true })
      .click();
    await choose(page, "Item ledger 2", "Synthetic Slice 1 expense");
    await composer
      .getByLabel("Description 2", { exact: true })
      .fill("Synthetic 18 percent item");
    await composer.getByLabel("Amount INR 2", { exact: true }).fill("200");
    await composer.getByLabel("GST % 2", { exact: true }).fill("18");
    await choose(page, "CGST account", "Synthetic Slice 2 cgst");
    await choose(page, "SGST / UTGST account", "Synthetic Slice 2 sgst");
    await composer
      .getByRole("button", { name: "Preview voucher entries", exact: true })
      .click();
    await expect(composer.getByRole("alert")).toContainText(
      "Record supplier state",
    );
    await composer
      .getByLabel("Supplier GST state code", { exact: true })
      .fill("19");
    await composer
      .getByLabel("Reviewed place-of-supply code", { exact: true })
      .fill("27");
    await composer
      .getByRole("button", { name: "Preview voucher entries", exact: true })
      .click();
    await expect(composer.getByRole("alert")).toContainText("require IGST");
    await composer
      .getByLabel("Reviewed place-of-supply code", { exact: true })
      .fill("19");
    await composer
      .getByRole("button", { name: "Preview voucher entries", exact: true })
      .click();
    await expect(
      composer.getByRole("region", {
        name: "Final voucher review",
        exact: true,
      }),
    ).toContainText("Total INR 341.00; GST INR 41.00");
    await composer
      .getByRole("button", { name: "Save voucher draft", exact: true })
      .click();
    await expect(composer.getByRole("status")).toContainText(
      "Voucher draft saved",
    );
    const pool = financePools[book].pool;
    const saved = (
      await pool.query(
        "SELECT id,calculation,payload FROM tpa.finance_book_vouchers WHERE book_id=$1 AND narration=$2",
        [book, narration],
      )
    ).rows[0];
    assert.equal(saved.calculation.taxPaise, 4100);
    assert.equal(saved.payload.gstSupply.placeOfSupply, "19");
    const url = `${base}/admin/workspaces/payments?book=${book}&ledgerView=Daybook&ledgerFilter=all&ledgerSearch=${saved.id}&ledgerRecord=${saved.id}`;
    await page.goto(url);
    const row = (p: Page) =>
      p
        .getByRole("region", { name: "Daybook", exact: true })
        .locator("article")
        .filter({ hasText: narration });
    await row(page)
      .getByRole("button", { name: "Submit voucher", exact: true })
      .click();
    await expect(row(page)).toContainText("Pending review");
    await reviewer.goto(url);
    await row(reviewer)
      .getByRole("button", { name: "Approve voucher", exact: true })
      .click();
    await expect(row(reviewer)).toContainText("Ready to post");
    await row(reviewer)
      .getByRole("button", { name: "Post voucher", exact: true })
      .click();
    await expect(reviewer.getByRole("region", { name: "Daybook", exact: true }).getByRole("status")).toContainText("posted");
    await expect.poll(async () => (await pool.query("SELECT status FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2", [book,saved.id])).rows[0].status).toBe("posted");
    const posted = (
      await pool.query(
        "SELECT status,payload,policy_snapshot FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2",
        [book, saved.id],
      )
    ).rows[0];
    assert.equal(posted.status, "posted");
    assert.equal(posted.policy_snapshot.payload.requireGstSupply, true);
    const ledger = (
      await pool.query(
        "SELECT sum(debit_paise-credit_paise)::text difference FROM tpa.finance_book_voucher_lines WHERE book_id=$1 AND voucher_id=$2",
        [book, saved.id],
      )
    ).rows[0];
    assert.equal(ledger.difference, "0");
    pass(
      `${book}: two-rate GST fails missing or contradictory supply facts, then previews/saves/submits/reviews/posts through real browser; exact component totals, retained supply/policy snapshots and balanced database lines`,
    );
  }
  assert.deepEqual(errors, []);
  await context.close();
  await reviewerContext.close();
}

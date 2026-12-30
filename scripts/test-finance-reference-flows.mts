import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { expect } from "@playwright/test";
import { legacyTransactionTemplates } from "../src/domain/ledger-legacy-transactions.ts";
import type { financeDashboardAcceptance } from "./test-finance-dashboard.mts";
export async function financeReferenceFlowsAcceptance({
  request,
  browser,
  base,
  financePools,
  cookies,
  output,
  pass,
}: Parameters<typeof financeDashboardAcceptance>[0]) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  await context.addCookies([
    { name: "better-auth.session_token", value: cookies[0], url: base },
  ]);
  const page = await context.newPage();
  for (const book of ["association", "study-circle"]) {
    const path = (part: string) => `/api/staff/ledger/${part}?book=${book}`,
      pool = financePools[book].pool;
    async function master(code: string, cls: string, group = "Reference QA") {
      const r = await request(path("accounts"), {
        action: "save",
        version: 0,
        code,
        name: `Synthetic reference ${code}`,
        class: cls,
        groupName: group,
        tags: [],
        details: {},
      });
      await request(path("accounts"), {
        action: "submit",
        id: r.id,
        version: 1,
      });
      await request(
        path("accounts"),
        { action: "approve", id: r.id, version: 2 },
        1,
      );
      return r.id;
    }
    const bank = await master("REF-BANK", "asset"),
      expense = await master("REF-EXPENSE", "expense"),
      income = await master("REF-INCOME", "income"),
      vendor = await master("REF-VENDOR", "liability", "Sundry Creditors"),
      customer = await master("REF-CUSTOMER", "asset", "Sundry Debtors"),
      fund = await master("REF-FUND", "fund");
    async function post(id: string) {
      let r = (
        await pool.query(
          "SELECT id,version FROM tpa.finance_book_vouchers WHERE id=$1",
          [id],
        )
      ).rows[0];
      r = await request(path("vouchers"), {
        action: "submit",
        id: r.id,
        version: r.version,
      });
      r = await request(
        path("vouchers"),
        { action: "approve", id: r.id, version: r.version },
        1,
      );
      return request(
        path("vouchers"),
        { action: "post", id: r.id, version: r.version },
        0,
      );
    }
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet("Instructions").addRow(["Synthetic original workbook"]);
    wb.addWorksheet("Lists", { state: "hidden" }).addRow(["Dr", "Cr"]);
    wb.addWorksheet("Expense").addRows([
      legacyTransactionTemplates.Expense,
      [
        "REF-E",
        "10-02-2027",
        "Synthetic reference REF-VENDOR",
        "REF-INV",
        "Synthetic reference REF-EXPENSE",
        "Synthetic original fee",
        "1000",
        "0",
        "",
        "No",
        "No",
        "None",
        "Synthetic legacy expense",
        "OLD-E-001",
      ],
    ]);
    wb.addWorksheet("Income").addRows([
      legacyTransactionTemplates.Income,
      [
        "REF-I",
        "10-02-2027",
        "Synthetic reference REF-CUSTOMER",
        "REF-RECEIPT",
        "Synthetic reference REF-INCOME",
        "Synthetic receipt",
        "2000",
        "0",
        "",
        "No",
        "None",
        "Synthetic legacy income",
        "OLD-I-001",
      ],
    ]);
    wb.addWorksheet("Journal").addRows([
      legacyTransactionTemplates.Journal,
      [
        "REF-J",
        "10-02-2027",
        "Synthetic reference REF-BANK",
        "100",
        "",
        "0",
        "",
        "REF-J",
        "Synthetic legacy journal",
        "OLD-J-001",
      ],
      [
        "REF-J",
        "10-02-2027",
        "Synthetic reference REF-FUND",
        "",
        "100",
        "0",
        "",
        "REF-J",
        "Synthetic legacy journal",
        "OLD-J-001",
      ],
    ]);
    async function upload(
      part: string,
      workbook: ExcelJS.Workbook,
      fields: Record<string, string>,
    ) {
      const form = new FormData();
      form.set(
        "file",
        new Blob([new Uint8Array(await workbook.xlsx.writeBuffer())]),
        "synthetic-original-reference.xlsx",
      );
      for (const [k, v] of Object.entries(fields)) form.set(k, v);
      const r = await fetch(base + path(part), {
        method: "POST",
        headers: {
          cookie: "better-auth.session_token=" + cookies[0],
          origin: base,
        },
        body: form,
      });
      const json = await r.json();
      assert.equal(r.status, 200, JSON.stringify(json));
      return json;
    }
    const preview = await upload("transaction-imports", wb, {
      format: "legacy",
    });
    assert.equal(preview.valid, true, JSON.stringify(preview.errors));
    assert.equal(preview.groups.length, 3);
    await request(path("transaction-imports"), {
      action: "commit",
      id: preview.id,
    });
    const imported = (
      await pool.query(
        "SELECT v.* FROM tpa.finance_book_vouchers v JOIN tpa.finance_book_import_vouchers i ON i.book_id=v.book_id AND i.voucher_id=v.id WHERE i.batch_id=$1",
        [preview.id],
      )
    ).rows;
    assert.deepEqual(imported.map((v) => v.kind).sort(), [
      "expense",
      "income",
      "journal",
    ]);
    for (const v of imported) {
      assert.ok(v.payload.referenceSource.rows.length);
      await post(v.id);
    }
    const duplicate = await upload("transaction-imports", wb, {
      format: "legacy",
    });
    assert.equal(duplicate.valid, false);
    pass(
      `${book}: original three-sheet transactions preserve original numbers/source rows, create typed drafts, independently post balanced expense/income/journal and reject duplicate source keys`,
    );
    const series = {
      prefix: "REF",
      category: "",
      pattern: "{prefix}/{date}/{sequence}",
      width: 4,
      start: 1,
      reset: "year",
      yearStartMonth: 1,
    };
    const early = await request(path("configuration"), {
      action: "save",
      kind: "numbering",
      version: 0,
      effectiveFrom: "2026-01-01",
      payload: {
        expense: { ...series, prefix: "REFE" },
        income: { ...series, prefix: "REFI" },
        journal: { ...series, prefix: "REFJ" },
      },
    });
    await request(path("configuration"), {
      action: "submit",
      id: early.id,
      version: 1,
    });
    await request(
      path("configuration"),
      { action: "approve", id: early.id, version: 2 },
      1,
    );
    const earlyCompany = await request(path("configuration"), {
      action: "save",
      kind: "company",
      version: 0,
      effectiveFrom: "2026-01-01",
      payload: {
        name: "Synthetic prior-year organisation " + book,
        address: "Synthetic prior-year QA",
      },
    });
    await request(path("configuration"), {
      action: "submit",
      id: earlyCompany.id,
      version: 1,
    });
    await request(
      path("configuration"),
      { action: "approve", id: earlyCompany.id, version: 2 },
      1,
    );
    const closing = new ExcelJS.Workbook();
    closing
      .addWorksheet("Closing Balances")
      .addRows([
        legacyTransactionTemplates["Closing Balances"],
        ["Synthetic reference REF-CUSTOMER", "", "", "", "0", "0", "500", "0"],
        ["Synthetic reference REF-FUND", "", "", "", "0", "0", "0", "500"],
      ]);
    closing
      .addWorksheet("Outstanding Bills")
      .addRows([
        legacyTransactionTemplates["Outstanding Bills"],
        [
          "Synthetic reference REF-CUSTOMER",
          "OLD-CUSTOMER-001",
          "01-12-2025",
          "31-12-2025",
          "500",
        ],
      ]);
    const cutover = await upload("cutovers", closing, {
      action: "save",
      from: "2025-01-01",
      to: "2025-12-31",
      entryDate: "2026-01-01",
      coverageNote:
        "Synthetic prior-year closing reconciled with all carried accounts and original pending bill.",
    });
    assert.equal(cutover.valid, true, JSON.stringify(cutover.errors));
    const prepared = await request(path("openings"), {
      action: "prepare",
      id: cutover.id,
      version: 1,
    });
    await post(prepared.voucherId);
    const ageing = await request(
      path("reports") +
        "&from=2026-01-01&to=2026-01-31&scope=ageing&unit=rupees",
    );
    assert.ok(JSON.stringify(ageing.analysis).includes("500.00"));
    assert.equal(
      (
        await pool.query(
          "SELECT jsonb_array_length(bills) AS n FROM tpa.finance_book_reference_cutovers WHERE workpaper_id=$1",
          [cutover.id],
        )
      ).rows[0].n,
      1,
    );
    pass(
      `${book}: original closing balances and outstanding bills save retained cutover, prepare reviewed opening journal and reconcile posted bill ageing without duplicating carry`,
    );
    const policy = await request(path("configuration"), {
      action: "save",
      kind: "tds",
      version: 0,
      effectiveFrom: "2027-02-03",
      payload: {
        enabled: false,
        sections: [],
        gstApplicable: true,
        cgstRateBps: 900,
        sgstRateBps: 900,
        igstRateBps: 1800,
        requireGstSupply: true,
      },
    });
    await request(path("configuration"), {
      action: "submit",
      id: policy.id,
      version: 1,
    });
    await request(
      path("configuration"),
      { action: "approve", id: policy.id, version: 2 },
      1,
    );
    const suspense = await master("RCM-SUSPENSE", "asset"),
      liability = await master("RCM-LIABILITY", "liability"),
      input = await master("RCM-INPUT", "asset");
    const source = imported.find((v) => v.kind === "expense");
    let gst = await request(path("gst-workpapers"), {
      action: "create",
      sourceVoucherId: source.id,
      rateBps: 1800,
      taxMode: "igst",
      gstSupply: {
        supplierState: "19",
        placeOfSupply: "27",
        supplyType: "domestic",
      },
      itcEligible: true,
      reason:
        "Synthetic CA-reviewed RCM applicability and eligible credit after actual tax payment.",
    });
    assert.equal(gst.facts.amounts[0], 18000);
    await request(
      path("gst-workpapers"),
      {
        action: "prepare",
        id: gst.id,
        version: gst.version,
        stage: "claim",
        entryDate: "2027-02-10",
        debitAccountIds: [input],
        creditAccountIds: [suspense],
      },
      0,
      400,
    );
    gst = await request(path("gst-workpapers"), {
      action: "prepare",
      id: gst.id,
      version: gst.version,
      stage: "accrual",
      entryDate: "2027-02-10",
      debitAccountIds: [suspense],
      creditAccountIds: [liability],
    });
    await post(gst.stages.accrual.voucherId);
    gst = await request(path("gst-workpapers"), {
      action: "prepare",
      id: gst.id,
      version: gst.version,
      stage: "payment",
      entryDate: "2027-02-11",
      debitAccountIds: [liability],
      creditAccountIds: [bank],
      paymentReference: "SYNTHETIC-CHALLAN-001",
    });
    await post(gst.stages.payment.voucherId);
    gst = await request(path("gst-workpapers"), {
      action: "prepare",
      id: gst.id,
      version: gst.version,
      stage: "claim",
      entryDate: "2027-02-12",
      debitAccountIds: [input],
      creditAccountIds: [suspense],
    });
    await post(gst.stages.claim.voucherId);
    const balance = (
      await pool.query(
        "SELECT a.id,coalesce(sum(l.debit_paise-l.credit_paise),0)::text AS balance FROM tpa.finance_book_accounts a LEFT JOIN (tpa.finance_book_voucher_lines l JOIN tpa.finance_book_vouchers v ON v.book_id=l.book_id AND v.id=l.voucher_id AND v.status='posted') ON l.book_id=a.book_id AND l.account_id=a.id WHERE a.book_id=$1 AND a.id=ANY($2::uuid[]) GROUP BY a.id",
        [book, [suspense, liability, input]],
      )
    ).rows;
    assert.equal(balance.find((b) => b.id === suspense).balance, "0");
    assert.equal(balance.find((b) => b.id === liability).balance, "0");
    assert.equal(balance.find((b) => b.id === input).balance, "18000");
    assert.equal(
      (
        await pool.query(
          "SELECT calculation FROM tpa.finance_book_vouchers WHERE id=$1",
          [source.id],
        )
      ).rows[0].calculation.totalPaise,
      100000,
    );
    await page.goto(
      `${base}/admin/workspaces/payments?book=${book}&ledgerView=GST+workpapers`,
    );
    await expect(
      page.getByRole("heading", { name: "RCM & input tax credit" }),
    ).toBeVisible();
    await page.getByLabel("Retained GST workpaper").selectOption(gst.id);
    await expect(
      page.getByRole("button", { name: "Open claim · posted" }),
    ).toBeVisible();
    await page.screenshot({
      path: `${output}/gst-workpapers-${book}.png`,
      fullPage: true,
    });
    pass(
      `${book}: RCM accrual → actual tax payment → eligible ITC claim requires independently posted prerequisites; source supplier payable stays unchanged and suspense/liability/input balances reconcile through API/database/browser`,
    );
    assert.ok(expense && income && vendor && customer && fund);
  }
  await context.close();
}

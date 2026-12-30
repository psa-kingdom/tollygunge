import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { starterTdsConfiguration } from "../src/domain/ledger-tds-starters.ts";
import type { financeDashboardAcceptance } from "./test-finance-dashboard.mts";
export async function financeAutomaticTdsAcceptance({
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
  for (const [book, tan, pan] of [
    ["association", "CALT12345A", "AAAAA0001A"],
    ["study-circle", "CALT12346A", "AAAAA0002A"],
  ]) {
    const path = (part: string) => `/api/staff/ledger/${part}?book=${book}`,
      pool = financePools[book].pool;
    async function config(kind: string, payload: object) {
      const r = await request(path("configuration"), {
        action: "save",
        kind,
        effectiveFrom: "2027-01-02",
        version: 0,
        payload,
      });
      await request(path("configuration"), {
        action: "submit",
        id: r.id,
        version: 1,
      });
      await request(
        path("configuration"),
        { action: "approve", id: r.id, version: 2 },
        1,
      );
      return r;
    }
    await config("company", {
      name: "Synthetic tax deductor " + book,
      address: "Synthetic local QA",
      pan,
      tan,
    });
    const starter = starterTdsConfiguration();
    await config("tds", {
      ...starter,
      enabled: true,
      automaticEnabled: true,
      caSignedBy: "Synthetic designated reviewer",
      caSignedOn: "2026-12-29",
      caSignoffReference: "Synthetic QA source; not statutory approval",
    });
    const accounts = (await request(path("accounts"))).accounts;
    async function master(code: string, cls: string, details: object = {}) {
      const r = await request(path("accounts"), {
        action: "save",
        version: 0,
        code,
        name: `Synthetic TDS ${code}`,
        class: cls,
        groupName: "Synthetic TDS",
        tags: [],
        details,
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
    const expense =
        accounts.find((a: { code: string }) => a.code === "S1-expense")?.id ??
        (await master("TDS-EXPENSE", "expense")),
      bank =
        accounts.find((a: { code: string }) => a.code === "S1-asset")?.id ??
        (await master("TDS-BANK", "asset"));
    const details = {
      tdsApplicable: "true",
      tdsSection: "professional",
      tdsDeductee: "Company",
      tdsResidency: "Resident",
      tdsPanAvailable: "Yes",
      pan: "BBBBB1234B",
    };
    const payee = await master("TDS-PAYEE", "liability", details),
      alias = await master("TDS-ALIAS", "liability", details),
      tax = await master("TDS-LIABILITY", "liability"),
      recovery = await master("TDS-RECOVERY", "asset");
    const voucher = (
      amount: number,
      event: string,
      economic = event,
      who = payee,
    ) => ({
      kind: "expense",
      counterAccountId: who,
      taxMode: "none",
      inclusive: false,
      recoverable: false,
      rounding: "none",
      withholdingPaise: 0,
      withholdingAccountId: tax,
      documentIds: [],
      items: [
        {
          accountId: expense,
          description: "Synthetic fee",
          amountPaise: amount,
          rateBps: 0,
        },
      ],
      automaticTds: {
        enabled: true,
        ruleId: "professional",
        payeeAccountId: who,
        economicKey: economic,
        eventKey: event,
        triggerDate: "2027-01-10",
        triggerKind: "credit",
      },
    });
    const body = (v: object, narration = "Synthetic automatic TDS") => ({
      action: "preview",
      entryDate: "2027-01-10",
      narration,
      voucher: v,
    });
    const missing = await request(
      path("vouchers"),
      body(voucher(6000000, "NO-HISTORY")),
      0,
      409,
    );
    assert.match(missing.error, /complete.*history|review.*history/i);
    const history = await request(path("tds-history"), {
      action: "save",
      version: 0,
      coverageThrough: "2027-01-02",
      deductorTan: tan,
      sourceName: "Synthetic zero baseline",
      sourceReference: "Synthetic accounting sign-off for isolated acceptance",
      completeDeclaration: true,
      zeroDeclaration: true,
    });
    await request(path("tds-history"), {
      action: "submit",
      id: history.id,
      version: 1,
    });
    await request(
      path("tds-history"),
      { action: "approve", id: history.id, version: 2 },
      1,
    );
    const preview = await request(
      path("vouchers"),
      body(voucher(6000000, "FEE-1")),
    );
    assert.equal(preview.result.input.withholdingPaise, 600000);
    async function post(v: object, narration: string) {
      let r = await request(path("vouchers"), {
        ...body(v, narration),
        action: "save",
        version: 0,
      });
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
      r = await request(
        path("vouchers"),
        { action: "post", id: r.id, version: r.version },
        0,
      );
      return r;
    }
    const first = await post(
      preview.result.input,
      "Synthetic automatic fee posted",
    );
    const second = await request(
      path("vouchers"),
      body(voucher(1000000, "FEE-2", "FEE-2", alias)),
    );
    assert.equal(second.result.input.withholdingPaise, 100000);
    assert.equal(
      second.result.input.automaticTds.previousDeductedPaise,
      600000,
    );
    assert.equal(second.result.input.automaticTds.payer.tan, tan);
    await request(
      path("vouchers"),
      body(voucher(1000000, "DUPLICATE", "FEE-1", alias)),
      0,
      409,
    );
    const stale = await request(path("vouchers"), {
      ...body(second.result.input, "Synthetic stale draft"),
      action: "save",
      version: 0,
    });
    await post(voucher(1000000, "FEE-3"), "Synthetic concurrent fee");
    await request(
      path("vouchers"),
      { action: "submit", id: stale.id, version: stale.version },
      0,
      409,
    );
    const advance = {
      ...voucher(1000000, "ADVANCE-1", "ADVANCE-INVOICE"),
      automaticTds: {
        ...voucher(1, "x").automaticTds,
        triggerKind: "advance",
        eventKey: "ADVANCE-1",
        economicKey: "ADVANCE-INVOICE",
      },
    };
    let paper = await request(path("tds-workpapers"), {
      action: "create",
      entryDate: "2027-01-10",
      narration: "Synthetic advance tax event",
      allocationKind: "advance",
      voucher: advance,
    });
    paper = await request(path("tds-workpapers"), {
      action: "save",
      id: paper.id,
      version: paper.version,
      treatment: "advance",
      treatmentNote: "Synthetic reviewed advance, paid net of calculated tax.",
      recoveryAccountId: recovery,
      tdsAccountId: tax,
      bankAccountId: bank,
    });
    paper = await request(path("tds-workpapers"), {
      action: "prepare",
      id: paper.id,
      version: paper.version,
    });
    const journal = (
      await pool.query("SELECT * FROM tpa.finance_book_vouchers WHERE id=$1", [
        paper.journalId,
      ])
    ).rows[0];
    let j = await request(path("vouchers"), {
      action: "submit",
      id: journal.id,
      version: journal.version,
    });
    j = await request(
      path("vouchers"),
      { action: "approve", id: j.id, version: j.version },
      1,
    );
    await request(
      path("vouchers"),
      { action: "post", id: j.id, version: j.version },
      0,
    );
    const invoice = await request(
      path("vouchers"),
      body(voucher(1000000, "ADVANCE-CREDIT", "ADVANCE-INVOICE")),
    );
    assert.equal(invoice.result.input.withholdingPaise, 0);
    assert.equal(invoice.result.input.automaticTds.incrementPaise, "0");
    const catchPayee = await master("TDS-CATCHUP", "liability", {
      ...details,
      pan: "CCCCC1234C",
    });
    const below = await request(
      path("vouchers"),
      body(voucher(4999900, "BELOW-THRESHOLD", "BELOW-THRESHOLD", catchPayee)),
    );
    assert.equal(below.result.input.withholdingPaise, 0);
    await post(below.result.input, "Synthetic below threshold");
    const crossing = voucher(
      200,
      "CROSSING-THRESHOLD",
      "CROSSING-THRESHOLD",
      catchPayee,
    );
    await request(path("vouchers"), body(crossing), 0, 409);
    let recoveryPaper = await request(path("tds-workpapers"), {
      action: "create",
      entryDate: "2027-01-10",
      narration: "Synthetic full threshold recovery",
      voucher: crossing,
    });
    recoveryPaper = await request(path("tds-workpapers"), {
      action: "save",
      id: recoveryPaper.id,
      version: recoveryPaper.version,
      treatment: "separate-recovery",
      treatmentNote:
        "Synthetic catch-up recovered separately without capping or negative payout.",
      recoveryAccountId: recovery,
      tdsAccountId: tax,
    });
    recoveryPaper = await request(path("tds-workpapers"), {
      action: "prepare",
      id: recoveryPaper.id,
      version: recoveryPaper.version,
    });
    await request(
      path("tds-workpapers"),
      {
        action: "resume",
        id: recoveryPaper.id,
        version: recoveryPaper.version,
      },
      0,
      409,
    );
    const recoveryJournal = (
      await pool.query("SELECT * FROM tpa.finance_book_vouchers WHERE id=$1", [
        recoveryPaper.journalId,
      ])
    ).rows[0];
    assert.equal(recoveryJournal.payload.lines[0].debitPaise, 500000);
    let rj = await request(path("vouchers"), {
      action: "submit",
      id: recoveryJournal.id,
      version: recoveryJournal.version,
    });
    rj = await request(
      path("vouchers"),
      { action: "approve", id: rj.id, version: rj.version },
      1,
    );
    await request(
      path("vouchers"),
      { action: "post", id: rj.id, version: rj.version },
      0,
    );
    const resumed = await request(path("tds-workpapers"), {
      action: "resume",
      id: recoveryPaper.id,
      version: recoveryPaper.version,
    });
    const original = (
      await pool.query("SELECT * FROM tpa.finance_book_vouchers WHERE id=$1", [
        resumed.voucherId,
      ])
    ).rows[0];
    assert.equal(original.payload.withholdingPaise, 0);
    assert.equal(
      original.payload.automaticTds.reuseAdjustmentEventId,
      recoveryJournal.id,
    );
    let rv = await request(path("vouchers"), {
      action: "submit",
      id: original.id,
      version: original.version,
    });
    rv = await request(
      path("vouchers"),
      { action: "approve", id: rv.id, version: rv.version },
      1,
    );
    await request(
      path("vouchers"),
      { action: "post", id: rv.id, version: rv.version },
      0,
    );
    const afterRecovery = await request(
      path("vouchers"),
      body(voucher(100000, "AFTER-RECOVERY", "AFTER-RECOVERY", catchPayee)),
    );
    assert.equal(afterRecovery.result.input.withholdingPaise, 10000);
    assert.equal(
      afterRecovery.result.input.automaticTds.previousDeductedPaise,
      500000,
    );
    const own = (
      await pool.query(
        "SELECT payload,calculation FROM tpa.finance_book_vouchers WHERE id=$1",
        [first.id],
      )
    ).rows[0];
    assert.equal(own.payload.automaticTds.payer.tan, tan);
    assert.equal(
      own.calculation.lines.reduce(
        (s: number, l: { debitPaise: number; creditPaise: number }) =>
          s + l.debitPaise - l.creditPaise,
        0,
      ),
      0,
    );
    await page.goto(
      `${base}/admin/workspaces/payments?book=${book}&ledgerView=TDS+workpapers`,
    );
    await expect(
      page.getByRole("heading", { name: "TDS workpapers", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /Synthetic advance tax event/ })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Synthetic advance tax event",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Open treatment journal" }),
    ).toBeVisible();
    await page.screenshot({
      path: `${output}/tds-workpapers-${book}.png`,
      fullPage: true,
    });
    pass(
      `${book}: reviewed automatic TDS, TAN-scoped zero history, canonical payee aliases, duplicate prevention, stale aggregate guard and posted advance-to-invoice allocation verified through API/database/browser`,
    );
  }
  await context.close();
}

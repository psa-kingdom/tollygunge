import { ledgerAmount } from "../src/domain/ledger-system.ts";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { expect, type Page } from "@playwright/test";
import type { financeDashboardAcceptance } from "./test-finance-dashboard.mts";

export async function financeOpeningAcceptance({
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
    }),
    reviewContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: "reduce",
    });
  await context.addCookies([
    { name: "better-auth.session_token", value: cookies[0], url: base },
  ]);
  await reviewContext.addCookies([
    { name: "better-auth.session_token", value: cookies[1], url: base },
  ]);
  const page = await context.newPage(),
    reviewer = await reviewContext.newPage(),
    errors: string[] = [];
  for (const p of [page, reviewer])
    p.on("pageerror", (error) => errors.push(error.message));
  for (const book of ["association", "study-circle"]) {
    const api = (part: string) => `/api/staff/ledger/${part}?book=${book}`,
      pool = financePools[book].pool;
    const workbook = new ExcelJS.Workbook();
    workbook
      .addWorksheet("Instructions")
      .addRow(["Synthetic legacy template fixture"]);
    workbook.addWorksheet("Lists", { state: "hidden" }).addRow(["Dr", "Cr"]);
    for (const [sheetName, headings, values] of [
      [
        "Vendors",
        [
          "Ledger Name *",
          "Opening Balance",
          "Dr / Cr",
          "PAN",
          "Bank Account No.",
          "Source note",
        ],
        [
          "Legacy Vendor " + book,
          "1000",
          "Cr",
          "AAAAA0000A",
          "000111",
          "Retain this original source value",
        ],
      ],
      [
        "Customers",
        ["Ledger Name *", "Opening Balance", "Dr / Cr"],
        ["Legacy Customer " + book, "750", "Dr"],
      ],
      [
        "Cash and Bank",
        [
          "Ledger Name *",
          "Purpose *",
          "Opening Balance",
          "Dr / Cr",
          "Account Number",
        ],
        ["Legacy Bank " + book, "Bank Account", "200", "Dr", "000222"],
      ],
      [
        "Other Ledgers",
        ["Ledger Name *", "Purpose", "Nature", "Opening Balance", "Dr / Cr"],
        ["Legacy Fund " + book, "General Reserve", "Equity", "0", "Cr"],
      ],
      [
        "Employees",
        ["Ledger Name *", "Opening Balance", "Dr / Cr"],
        ["Legacy Employee " + book, "0", "Cr"],
      ],
    ] as [string, string[], string[]][]) {
      const sheet = workbook.addWorksheet(sheetName);
      sheet.addRow(headings);
      sheet.addRow(values);
    }
    const source = `${output}/${book}-legacy-masters.xlsx`;
    await workbook.xlsx.writeFile(source);
    await page.goto(
      `${base}/admin/workspaces/payments?book=${book}&ledgerView=Chart%20of%20accounts`,
    );
    await page
      .getByRole("button", { name: "Import accounts", exact: true })
      .click();
    const imports = page.getByRole("region", {
      name: "Master import",
      exact: true,
    });
    await imports
      .getByLabel("Filled master workbook or CSV (up to 2 MB)", { exact: true })
      .setInputFiles(source);
    await imports
      .getByRole("button", { name: "Preview import", exact: true })
      .click();
    await expect(
      imports.getByRole("cell", {
        name: "Ready for draft import",
        exact: true,
      }),
    ).toHaveCount(5);
    await expect(
      imports.getByText("Vendors: source column mapping", { exact: true }),
    ).toBeVisible();
    await imports
      .getByRole("button", {
        name: "Create reviewed-import drafts",
        exact: true,
      })
      .click();
    await expect(imports).toContainText("Master drafts imported.");
    const masters = (
      await pool.query(
        "SELECT id,code,name,details,status FROM tpa.finance_book_accounts WHERE book_id=$1 AND 'ledger-reference'=ANY(tags)",
        [book],
      )
    ).rows;
    assert.equal(masters.length, 5);
    const vendor = masters.find((row) => row.name.startsWith("Legacy Vendor")),
      bank = masters.find((row) => row.name.startsWith("Legacy Bank"));
    assert.equal(vendor.details.bankAccount, "000111");
    assert.equal(
      vendor.details.legacyValue5,
      "Retain this original source value",
    );
    assert.equal(bank.details.bankAccount, "000222");
    const date = "2029-04-01";
    const period = await request(api("periods"), {
      action: "create",
      code: "REDESIGN-OPENING-2029",
      startsOn: date,
      endsOn: "2030-03-31",
    });
    await request(api("periods"), {
      action: "submit",
      id: period.id,
      version: 1,
    });
    await request(
      api("periods"),
      { action: "approve", id: period.id, version: 2 },
      1,
    );
    await page
      .getByRole("navigation", { name: "Ledger modules", exact: true })
      .getByRole("button", { name: "Accounts", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Opening workpapers", exact: true })
      .click();
    const paper = page.getByRole("region", {
      name: "Opening workpapers",
      exact: true,
    });
    await paper.getByLabel("Opening cutover date", { exact: true }).fill(date);
    await paper
      .getByLabel("Coverage / reconciliation note", { exact: true })
      .fill(
        "Synthetic reviewed legacy opening targets; include existing posted carry without copying it again.",
      );
    await paper
      .getByRole("button", {
        name: "Use master opening proposals",
        exact: true,
      })
      .click();
    await expect(
      paper.getByRole("combobox", { name: /^Opening master / }),
    ).toHaveCount(5);
    await paper
      .getByRole("button", { name: "Save opening workpaper", exact: true })
      .click();
    await expect(paper).toContainText("Opening workpaper saved.");
    let stored = (
      await pool.query(
        "SELECT * FROM tpa.finance_book_opening_workpapers WHERE book_id=$1 ORDER BY created_at DESC LIMIT 1",
        [book],
      )
    ).rows[0];
    assert.equal(stored.status, "draft");
    assert.equal(stored.voucher_id, null);
    assert.equal(stored.target_lines.length, 5);
    await expect(
      paper.getByRole("button", {
        name: "Prepare balanced opening journal",
        exact: true,
      }),
    ).toBeDisabled();
    await request(
      api("openings"),
      { action: "prepare", id: stored.id, version: stored.version },
      0,
      409,
    );
    for (const master of masters) {
      await request(api("accounts"), {
        action: "submit",
        id: master.id,
        version: 1,
      });
      await request(
        api("accounts"),
        { action: "approve", id: master.id, version: 2 },
        1,
      );
    }
    const search = paper.getByRole("combobox", { name: /^Opening master / });
    let bankIndex = -1;
    for (let i = 0; i < (await search.count()); i++)
      if ((await search.nth(i).inputValue()).startsWith("Legacy Bank"))
        bankIndex = i;
    assert.ok(bankIndex >= 0);
    await paper
      .getByLabel(`Target amount INR ${bankIndex + 1}`, { exact: true })
      .fill("250");
    await expect(
      paper.getByRole("button", {
        name: "Include posted carry as explicit targets",
        exact: true,
      }),
    ).toBeEnabled();
    await paper
      .getByRole("button", {
        name: "Include posted carry as explicit targets",
        exact: true,
      })
      .click();
    await paper
      .getByRole("button", { name: "Save opening workpaper", exact: true })
      .click();
    await expect(paper).toContainText("Opening workpaper saved.");
    await paper
      .getByRole("button", {
        name: "Prepare balanced opening journal",
        exact: true,
      })
      .click();
    await expect(paper).toContainText("Balanced journal draft prepared.");
    stored = (
      await pool.query(
        "SELECT * FROM tpa.finance_book_opening_workpapers WHERE book_id=$1 AND id=$2",
        [book, stored.id],
      )
    ).rows[0];
    assert.equal(stored.status, "prepared");
    const retry = await request(api("openings"), {
      action: "prepare",
      id: stored.id,
      version: 1,
    });
    assert.equal(retry.voucherId, stored.voucher_id);
    await request(
      `/api/staff/ledger/openings?book=${book === "association" ? "study-circle" : "association"}`,
      { action: "prepare", id: stored.id, version: stored.version },
      0,
      404,
    );
    const prepared = (
      await pool.query(
        "SELECT * FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2",
        [book, stored.voucher_id],
      )
    ).rows[0];
    assert.equal(prepared.status, "draft");
    assert.equal(prepared.calculation.totalPaise, 100000);
    await request(
      api("vouchers"),
      {
        action: "save",
        id: prepared.id,
        version: 1,
        entryDate: date,
        narration: "Synthetic attempted detach",
        voucher: { kind: "journal", lines: prepared.payload.lines },
      },
      0,
      409,
    );
    await paper
      .getByRole("button", { name: "Open opening journal", exact: true })
      .click();
    const article = (p: Page) =>
      p
        .getByRole("region", { name: "Daybook", exact: true })
        .locator("article")
        .filter({ hasText: "Opening workpaper: Synthetic reviewed legacy" });
    await article(page)
      .getByRole("button", { name: "Submit voucher", exact: true })
      .click();
    await expect(
      page
        .getByRole("region", { name: "Daybook", exact: true })
        .getByRole("status"),
    ).toContainText("submitted");
    await request(
      api("vouchers"),
      { action: "approve", id: prepared.id, version: 2 },
      0,
      403,
    );
    await reviewer.goto(
      `${base}/admin/workspaces/payments?book=${book}&ledgerView=Daybook&ledgerFilter=all&ledgerSearch=${prepared.id}&ledgerRecord=${prepared.id}`,
    );
    await article(reviewer)
      .getByRole("button", { name: "Approve voucher", exact: true })
      .click();
    await expect(article(reviewer)).toContainText("Ready to post");
    await article(reviewer)
      .getByRole("button", { name: "Post voucher", exact: true })
      .click();
    await expect(
      reviewer
        .getByRole("region", { name: "Daybook", exact: true })
        .getByRole("status"),
    ).toContainText("posted");
    const report = await request(api("reports") + `&from=${date}&to=${date}`);
    for (const target of stored.target_lines)
      assert.equal(
        report.balances.find(
          (row: { id: string }) => row.id === target.accountId,
        ).closing_paise,
        String(target.debitPaise - target.creditPaise),
      );
    const summary = await request(api("summary") + `&from=${date}&to=${date}`);
    const expectedOpeningDebit = stored.target_lines.reduce(
        (sum: bigint, row: { debitPaise: number }) =>
          sum + BigInt(row.debitPaise),
        BigInt(0),
      ),
      expectedOpeningCredit = stored.target_lines.reduce(
        (sum: bigint, row: { creditPaise: number }) =>
          sum + BigInt(row.creditPaise),
        BigInt(0),
      );
    assert.equal(summary.opening.debit, String(expectedOpeningDebit));
    assert.equal(summary.opening.credit, String(expectedOpeningCredit));
    await page.goto(
      `${base}/admin/workspaces/payments?book=${book}&ledgerView=Reports&ledgerFrom=${date}&ledgerTo=${date}`,
    );
    await expect(
      page.getByLabel("Book position", { exact: true }),
    ).toContainText("₹" + ledgerAmount(expectedOpeningDebit));
    const download = page.waitForEvent("download");
    await page
      .getByRole("link", { name: "Download Excel report", exact: true })
      .click();
    const file = await download;
    await file.saveAs(`${output}/${book}-opening-report.xlsx`);
    const exported = new ExcelJS.Workbook();
    await exported.xlsx.readFile(`${output}/${book}-opening-report.xlsx`);
    assert.ok(exported.worksheets.length);
    const future = "2031-04-01";
    const futurePeriod = await request(api("periods"), {
      action: "create",
      code: "REDESIGN-OPENING-2031",
      startsOn: future,
      endsOn: "2032-03-31",
    });
    await request(api("periods"), {
      action: "submit",
      id: futurePeriod.id,
      version: 1,
    });
    await request(
      api("periods"),
      { action: "approve", id: futurePeriod.id, version: 2 },
      1,
    );
    const carried = await request(api("openings") + `&date=${future}`);
    const laterTargets = carried.carry.map(
      (row: { account_id: string; balance: string }) => {
        let n = BigInt(row.balance);
        if (row.account_id === bank.id) n += BigInt(100);
        if (row.account_id === vendor.id) n -= BigInt(100);
        return {
          accountId: row.account_id,
          debitPaise: n > BigInt(0) ? Number(n) : 0,
          creditPaise: n < BigInt(0) ? Number(-n) : 0,
        };
      },
    );
    const later = await request(api("openings"), {
      action: "save",
      version: 0,
      entryDate: future,
      coverageNote:
        "Synthetic stale-carry protection workpaper; all carried masters explicitly included.",
      targets: laterTargets,
    });
    const laterPrepared = await request(api("openings"), {
      action: "prepare",
      id: later.id,
      version: 1,
    });
    const previousAccounts = (
      await pool.query(
        "SELECT id,code FROM tpa.finance_book_accounts WHERE book_id=$1 AND code IN ('S1-asset','S1-income')",
        [book],
      )
    ).rows;
    const backdated = await request(api("vouchers"), {
      action: "save",
      version: 0,
      entryDate: "2029-04-02",
      narration: "Synthetic intervening posted carry",
      voucher: {
        kind: "journal",
        lines: [
          {
            accountId: previousAccounts.find((row) => row.code === "S1-asset")
              .id,
            debitPaise: 100,
            creditPaise: 0,
            memo: "Synthetic carry change",
          },
          {
            accountId: previousAccounts.find((row) => row.code === "S1-income")
              .id,
            debitPaise: 0,
            creditPaise: 100,
            memo: "Synthetic carry change",
          },
        ],
      },
    });
    await request(api("vouchers"), {
      action: "submit",
      id: backdated.id,
      version: 1,
    });
    await request(
      api("vouchers"),
      { action: "approve", id: backdated.id, version: 2 },
      1,
    );
    await request(
      api("vouchers"),
      { action: "post", id: backdated.id, version: 3 },
      1,
    );
    const stale = await request(
      api("vouchers"),
      { action: "submit", id: laterPrepared.voucherId, version: 1 },
      0,
      409,
    );
    assert.match(stale.error, /carry changed/i);
    assert.equal(
      (
        await pool.query(
          "SELECT status FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2",
          [book, laterPrepared.voucherId],
        )
      ).rows[0].status,
      "draft",
    );
    await request(api("vouchers"), {
      action: "withdraw",
      id: laterPrepared.voucherId,
      version: 1,
      reason:
        "Synthetic stale workpaper retained; do not post outdated targets.",
    });
    const manyLines = Array.from({ length: 500 }, (_, index) => ({
      accountId: index % 2 ? vendor.id : bank.id,
      debitPaise: index % 2 ? 0 : 1,
      creditPaise: index % 2 ? 1 : 0,
      memo: "Synthetic large opening line",
    }));
    const large = await request(api("vouchers"), {
      action: "preview",
      entryDate: future,
      voucher: { kind: "journal", lines: manyLines },
    });
    assert.equal(large.result.lines.length, 500);
    await request(
      api("vouchers"),
      {
        action: "preview",
        entryDate: future,
        voucher: { kind: "journal", lines: [...manyLines, manyLines[0]] },
      },
      0,
      400,
    );
    pass(
      `${book}: a backdated post invalidates a prepared opening before submission; the unposted draft can be withdrawn with retained provenance; 500-line balanced preview is bounded and 501 lines rejected`,
    );
    pass(
      `${book}: original five-sheet legacy workbook maps and retains references; unbalanced/unapproved opening targets stay outside books; explicit carry/counterparts prepare once, independent browser review/posts only the delta and reconciles every target plus footer/download`,
    );
  }
  assert.deepEqual(errors, []);
  await context.close();
  await reviewContext.close();
}

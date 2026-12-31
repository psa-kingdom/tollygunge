import assert from "node:assert/strict";
import { writeFile, readFile } from "node:fs/promises";
import { expect } from "@playwright/test";
import type { financeDashboardAcceptance } from "./test-finance-dashboard.mts";
import { switchLedgerBook } from "./test-finance-ui.mts";
import ExcelJS from "exceljs";
import { ledgerAmount } from "../src/domain/ledger-system.ts";

/** Run inside the disposable harness, with restricted runtime DB identities. */
export async function financeRedesignAcceptance({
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
  const page = await context.newPage(),
    errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  for (const book of ["association", "study-circle"]) {
    const api = (part: string) => `/api/staff/ledger/${part}?book=${book}`;
    await page.goto(
      `${base}/admin/workspaces/payments?book=${book}&ledgerView=Settings`,
    );
    const settings = page.getByRole("region", {
      name: "Book settings",
      exact: true,
    });
    await expect(settings).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Ledger modules", exact: true }),
    ).toHaveCount(0);
    await expect(
      settings.getByLabel("Company / organisation name", { exact: true }),
    ).not.toHaveValue("");
    await expect(
      settings.getByLabel("Company / organisation name", { exact: true }),
    ).toBeDisabled();
    const csv = `${output}/${book}-organisation.csv`;
    await writeFile(
      csv,
      "Effective from,Organisation name,Address,Entity type,Registration type,Registration number,GSTIN,PAN,TAN,State\n2030-04-01,Synthetic imported " +
        book +
        ",Kolkata,Association,,,,AAAAA0000A,AAAA00000A,West Bengal\n",
    );
    await settings
      .getByText("Bulk import organisation settings", { exact: true })
      .click();
    await settings
      .getByLabel("Configuration workbook", { exact: true })
      .setInputFiles(csv);
    await settings
      .getByRole("button", {
        name: "Preview configuration import",
        exact: true,
      })
      .click();
    await expect(
      settings.getByRole("cell", { name: "Valid draft", exact: true }),
    ).toBeVisible();
    await settings
      .getByRole("button", { name: "Create configuration drafts", exact: true })
      .click();
    await expect(settings).toContainText("Imported as dated drafts.");
    const pool = financePools[book].pool;
    const imported = (
      await pool.query(
        "SELECT * FROM tpa.finance_book_configuration WHERE book_id=$1 AND payload->>'name'=$2",
        [book, "Synthetic imported " + book],
      )
    ).rows;
    assert.equal(imported.length, 1);
    assert.equal(imported[0].status, "draft");
    assert.equal(imported[0].payload.tan, "AAAA00000A");
    const batch = (
      await pool.query(
        "SELECT * FROM tpa.finance_book_configuration_imports WHERE book_id=$1 AND kind='company'",
        [book],
      )
    ).rows[0];
    const retry = await request(
      api("configuration-imports") + "&kind=company",
      { action: "commit", id: batch.id },
    );
    assert.deepEqual(retry.configurationIds, [imported[0].id]);
    await request(api("configuration"), {
      action: "submit",
      id: imported[0].id,
      version: 1,
    });
    await request(
      api("configuration"),
      { action: "approve", id: imported[0].id, version: 2 },
      0,
      403,
    );
    await request(
      api("configuration"),
      { action: "approve", id: imported[0].id, version: 2 },
      1,
    );
    await request(
      `/api/staff/ledger/configuration-imports?book=${book === "association" ? "study-circle" : "association"}&kind=company`,
      { action: "commit", id: batch.id },
      0,
      404,
    );
    pass(
      `${book}: organisation workbook previews, persists a draft with PAN/TAN, retries without duplicates and requires independent approval; cross-book batch rejected`,
    );

    await settings
      .getByRole("button", { name: "TDS Configuration", exact: true })
      .click();
    await settings
      .getByText("Bulk import TDS configuration", { exact: true })
      .click();
    const rulesCsv = `${output}/${book}-rules.csv`;
    await writeFile(
      rulesCsv,
      "Effective from,Section,Previous section,Description,Rate bps,Individual rate bps,Period limit paise,Bill limit paise,Period,Source\n2030-04-01,SYNTHETIC,TEST,Synthetic test only,100,100,100000,0,year,Synthetic reviewer source\n",
    );
    await settings
      .getByLabel("Configuration workbook", { exact: true })
      .setInputFiles(rulesCsv);
    await settings
      .getByRole("button", {
        name: "Preview configuration import",
        exact: true,
      })
      .click();
    await expect(
      settings.getByRole("cell", { name: "Valid draft", exact: true }),
    ).toBeVisible();
    await settings
      .getByRole("button", { name: "Create configuration drafts", exact: true })
      .click();
    await expect(settings).toContainText("Imported as dated drafts.");
    const rules = (
      await pool.query(
        "SELECT * FROM tpa.finance_book_configuration WHERE book_id=$1 AND kind='tds' AND effective_from='2030-04-01'",
        [book],
      )
    ).rows[0];
    assert.equal(rules.status, "draft");
    assert.equal(rules.payload.enabled, false);
    assert.equal(rules.payload.sections[0].section, "SYNTHETIC");
    pass(
      `${book}: typed TDS import preserves reviewed-source fields and creates disabled dated rules without activating them`,
    );
    await page
      .getByRole("button", { name: "Back to finance", exact: true })
      .click();
    await page
      .getByRole("navigation", { name: "Ledger modules", exact: true })
      .getByRole("button", { name: "Accounts", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Import accounts", exact: true })
      .click();
    const mastersCsv = `${output}/${book}-parties-assets.csv`;
    await writeFile(
      mastersCsv,
      "Code,Name,Class,Group,Tags,Address,GSTIN,PAN,Registered legal name,Bank name,Bank account / IBAN,Payment terms\nREDESIGN-CUSTOMER,Synthetic customer company,asset,Sundry Debtors,customer,Kolkata,,AAAAA0000A,Synthetic customer company,Test Bank,000123,Net 30 days\nREDESIGN-SUPPLIER,Synthetic supplier company,liability,Sundry Creditors,supplier,Kolkata,,BBBBB0000B,Synthetic supplier company,Test Bank,000456,Net 30 days\nREDESIGN-EQUIPMENT,Synthetic equipment,asset,Fixed Assets,asset,,,,,,,\nREDESIGN-LOAN,Synthetic loan,liability,Borrowings,liability,,,,,,,\n",
    );
    const masterImport = page.getByRole("region", {
      name: "Master import",
      exact: true,
    });
    await masterImport
      .getByLabel("Filled master workbook or CSV (up to 2 MB)", { exact: true })
      .setInputFiles(mastersCsv);
    await masterImport
      .getByRole("button", { name: "Preview import", exact: true })
      .click();
    await expect(
      masterImport.getByRole("cell", {
        name: "Ready for draft import",
        exact: true,
      }),
    ).toHaveCount(4);
    await masterImport
      .getByRole("button", {
        name: "Create reviewed-import drafts",
        exact: true,
      })
      .click();
    await expect(masterImport).toContainText("Master drafts imported.");
    const parties = (
      await pool.query(
        "SELECT code,details,status FROM tpa.finance_book_accounts WHERE book_id=$1 AND code IN ('REDESIGN-CUSTOMER','REDESIGN-SUPPLIER','REDESIGN-EQUIPMENT','REDESIGN-LOAN')",
        [book],
      )
    ).rows;
    assert.equal(parties.length, 4);
    assert.ok(parties.every((row) => row.status === "draft"));
    assert.equal(
      parties.find((row) => row.code === "REDESIGN-SUPPLIER").details
        .bankAccount,
      "000456",
    );
    pass(
      `${book}: customer, supplier, asset and liability master bulk import persists four independently reviewable drafts, including bank identifiers as text`,
    );
    await page
      .getByRole("navigation", { name: "Ledger modules", exact: true })
      .getByRole("button", { name: "Accounts", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Master creation", exact: true })
      .click();
    const master = page.getByRole("region", {
      name: "Master creation",
      exact: true,
    });
    for (const nature of [
      "Expense",
      "Asset",
      "Liability",
      "Income",
      "Equity / fund",
    ]) {
      await master
        .getByRole("navigation", { name: "Master nature", exact: true })
        .getByRole("button", { name: nature, exact: true })
        .click();
      await expect(
        master.getByRole("complementary", {
          name: "Live ledger preview",
          exact: true,
        }),
      ).toContainText(nature);
    }
    await master
      .getByRole("navigation", { name: "Master nature", exact: true })
      .getByRole("button", { name: "Asset", exact: true })
      .click();
    await master
      .getByLabel("Ledger purpose", { exact: true })
      .selectOption("Fixed Asset");
    await master.getByLabel("Code", { exact: true }).fill("REDESIGN-ASSET");
    await master
      .getByLabel("Name", { exact: true })
      .fill("Synthetic presentation equipment");
    await master.getByLabel("GST applicable", { exact: true }).check();
    await expect(
      master.getByRole("complementary", {
        name: "Live ledger preview",
        exact: true,
      }),
    ).toContainText("Fixed Assets");
    await master
      .getByRole("button", { name: "Save master draft", exact: true })
      .click();
    await expect(master).toContainText("Master draft saved");
    const account = (
      await pool.query(
        "SELECT details,class,group_name FROM tpa.finance_book_accounts WHERE book_id=$1 AND code='REDESIGN-ASSET'",
        [book],
      )
    ).rows[0];
    assert.equal(account.class, "asset");
    assert.equal(account.details.ledgerPurpose, "Fixed Asset");
    assert.equal(account.details.gstApplicable, "true");
    const summary = await request(api("summary"));
    assert.equal(
      summary.masters.total,
      (
        await pool.query(
          "SELECT count(*)::int n FROM tpa.finance_book_accounts WHERE book_id=$1",
          [book],
        )
      ).rows[0].n,
    );
    await expect
      .poll(() => page.getByLabel("Book position", { exact: true }).innerText())
      .toContain(String(summary.masters.total));
    pass(
      `${book}: all five master natures and live classification preview work; asset purpose and GST flag survive backend/database persistence; footer count reconciles`,
    );

    await page
      .getByRole("navigation", { name: "Ledger modules", exact: true })
      .getByRole("button", { name: "Reports", exact: true })
      .click();
    await page.getByLabel("Report", { exact: true }).selectOption("balance");
    const preview = page.getByRole("region", {
      name: "Live report preview",
      exact: true,
    });
    const frame = preview.frameLocator(
      'iframe[title="Report document preview"]',
    );
    await expect(frame.locator("body")).toContainText("Balance");
    const first = await preview.locator("iframe").getAttribute("srcdoc");
    await page
      .getByLabel("Display amounts in", { exact: true })
      .selectOption("lakhs");
    await expect
      .poll(() => preview.locator("iframe").getAttribute("srcdoc"))
      .not.toBe(first);
    const second = await preview.locator("iframe").getAttribute("srcdoc");
    await page.getByLabel("Company identifiers", { exact: true }).uncheck();
    await expect
      .poll(() => preview.locator("iframe").getAttribute("srcdoc"))
      .not.toBe(second);
    const download = page.waitForEvent("download");
    await page
      .getByRole("link", {
        name: "Download printable HTML statements",
        exact: true,
      })
      .click();
    const file = await download;
    await file.saveAs(`${output}/${book}-preview-match.html`);
    assert.equal(
      await readFile(`${output}/${book}-preview-match.html`, "utf8"),
      await preview.locator("iframe").getAttribute("srcdoc"),
    );
    await expect(
      preview.getByRole("button", { name: "Print / Save PDF", exact: true }),
    ).toBeEnabled();
    for (const theme of ["light", "dark"]) {
      await page.evaluate(
        (mode) => (document.documentElement.dataset.colorMode = mode),
        theme,
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(200);
      await page.screenshot({
        path: `${output}/redesign-${book}-${theme}.png`,
        fullPage: true,
      });
    }
    const party = await request(api("accounts"), {
      action: "save",
      version: 0,
      code: "REPORT-PARTY",
      name: "Synthetic report customer",
      class: "asset",
      groupName: "Sundry Debtors",
      tags: ["synthetic"],
      details: {
        ledgerPurpose: "Customer (Sundry Debtor)",
        paymentTerms: "Net 30 days",
      },
    });
    await request(api("accounts"), {
      action: "submit",
      id: party.id,
      version: 1,
    });
    await request(
      api("accounts"),
      { action: "approve", id: party.id, version: 2 },
      1,
    );
    const fixtureAccounts = (
      await pool.query(
        "SELECT id,code FROM tpa.finance_book_accounts WHERE book_id=$1 AND code IN ('S1-income','S1-asset')",
        [book],
      )
    ).rows;
    const income = fixtureAccounts.find((row) => row.code === "S1-income").id,
      bank = fixtureAccounts.find((row) => row.code === "S1-asset").id;
    const journal = await request(api("vouchers"), {
      action: "save",
      version: 0,
      entryDate: "2027-02-12",
      narration: "Synthetic ageing report fixture",
      voucher: {
        kind: "journal",
        lines: [
          {
            accountId: party.id,
            debitPaise: 100000,
            creditPaise: 0,
            memo: "Synthetic customer invoice",
          },
          {
            accountId: income,
            debitPaise: 0,
            creditPaise: 100000,
            memo: "Synthetic income",
          },
          {
            accountId: bank,
            debitPaise: 60000,
            creditPaise: 0,
            memo: "Synthetic part receipt",
          },
          {
            accountId: party.id,
            debitPaise: 0,
            creditPaise: 60000,
            memo: "Synthetic settlement",
          },
        ],
      },
    });
    await request(api("vouchers"), {
      action: "submit",
      id: journal.id,
      version: 1,
    });
    await request(
      api("vouchers"),
      { action: "approve", id: journal.id, version: 2 },
      1,
    );
    await request(
      api("vouchers"),
      { action: "post", id: journal.id, version: 3 },
      1,
    );
    await page.goto(
      `${base}/admin/workspaces/payments?book=${book}&ledgerView=Reports&ledgerFrom=2027-01-01&ledgerTo=2027-03-31`,
    );
    await page
      .getByLabel("Display amounts in", { exact: true })
      .selectOption("rupees");
    for (const [scope, title] of [
      ["mis", "Management information statement"],
      ["ratios", "Ratio analysis"],
      ["comparatives", "Prior-year comparatives"],
      ["ageing", "Receivables and payables ageing"],
      ["notes", "Notes and disclosures"],
    ]) {
      await page.getByLabel("Report", { exact: true }).selectOption(scope);
      const analysis = page.getByRole("region", {
        name: "Analytical report",
        exact: true,
      });
      await expect(
        analysis.getByRole("heading", { name: title, exact: true }),
      ).toBeVisible();
      const json = await request(
        api("reports") +
          `&scope=${scope}&from=2027-01-01&to=2027-03-31&unit=rupees`,
      );
      assert.equal(json.analysis.title, title);
      if (scope === "ratios")
        assert.equal(json.analysis.tables[0].rows.length, 13);
      if (scope === "ageing") {
        const row = json.analysis.tables[0].rows.find((row: string[]) =>
          row[0].startsWith("REPORT-PARTY"),
        );
        assert.equal(row[11], ledgerAmount("40000", "rupees", json.decimals));
        assert.equal(row[3], ledgerAmount("40000", "rupees", json.decimals));
      }
      await expect(
        page
          .frameLocator('iframe[title="Report document preview"]')
          .locator("body"),
      ).toContainText(title);
      const download = page.waitForEvent("download");
      await page
        .getByRole("link", { name: "Download Excel report", exact: true })
        .click();
      const file = await download;
      const target = `${output}/${book}-${scope}.xlsx`;
      await file.saveAs(target);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(target);
      assert.ok(workbook.worksheets.length >= 2);
    }
    await page.getByLabel("Report", { exact: true }).selectOption("ageing");
    await page
      .getByRole("button", { name: /^View ledger REPORT-PARTY/ })
      .click();
    await expect(page.getByLabel("Report", { exact: true })).toHaveValue(
      "account",
    );
    await expect(
      page.getByRole("region", { name: "Book reports", exact: true }),
    ).toContainText("Synthetic customer invoice");
    const issued = (
      await pool.query(
        "SELECT number FROM tpa.finance_book_vouchers WHERE book_id=$1 AND id=$2",
        [book, journal.id],
      )
    ).rows[0].number;
    await page
      .getByRole("region", { name: "Book reports", exact: true })
      .getByRole("button", { name: issued, exact: true })
      .first()
      .click();
    await expect(
      page.getByRole("region", { name: "Daybook", exact: true }),
    ).toContainText("Synthetic ageing report fixture");
    pass(
      `${book}: posted customer charge/settlement reconciles FIFO ageing, all five analytical modes preview and download valid workbooks, 13 ratio rows remain explicit and ledger/voucher drilldowns retain book context`,
    );
    await switchLedgerBook(
      page,
      book === "association" ? "study-circle" : "association",
    );
    pass(
      `${book}: report selection, units and content toggles regenerate the exact downloaded HTML; both themes captured and confirmed book switch clears report context`,
    );
  }
  assert.deepEqual(errors, []);
  await context.close();
}

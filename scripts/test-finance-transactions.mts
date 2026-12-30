import { switchLedgerBook } from "./test-finance-ui.mts";
import assert from "node:assert/strict";
import { writeFile, readFile } from "node:fs/promises";
import ExcelJS from "exceljs";
import { randomUUID } from "node:crypto";
import { expect, type Browser, type Page } from "@playwright/test";
import type { Pool } from "pg";

// Only invoked inside the owner-checked, disposable three-database harness.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = Record<string, any>;
export async function financeTransactionAcceptance({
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
    (await db.query("SELECT current_database() AS name")).rows[0].name,
    /^tpa_acceptance_books_[a-f0-9]+$/,
  );
  const errors: string[] = [];
  const actors = await Promise.all(
    [0, 1, 4].map(async (actor) => {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 1100 },
      });
      await context.addCookies([
        { name: "better-auth.session_token", value: cookies[actor], url: base },
      ]);
      const page = await context.newPage();
      page.on("pageerror", (error) => errors.push(error.message));
      return { context, page };
    }),
  );
  const [preparer, reviewer, approver] = actors.map((actor) => actor.page);
  const api = (book: string, part: string, query = "") =>
    `/api/staff/ledger/${part}?book=${book}${query}`;
  const url = (book: string, view: string, query = "") =>
    `${base}/admin/workspaces/payments?book=${book}&ledgerView=${view}${query}`;
  const queue = (page: Page) =>
    page.getByRole("region", { name: "Daybook", exact: true });
  const sources = (page: Page) =>
    page.getByRole("region", { name: "Sources and ownership", exact: true });
  async function choose(page: Page, label: string, name: string) {
    await page.getByRole("combobox", { name: label, exact: true }).fill(name);
    await page.getByRole("option").filter({ hasText: name }).first().click();
  }
  async function voucher(page: Page, book: string, id: string) {
    await page.goto(
      url(book, "Daybook", `&ledgerFilter=all&ledgerSearch=${id}`),
    );
    await expect(queue(page)).toContainText("Synthetic Slice 2");
  }
  try {
    for (const book of ["association", "study-circle"]) {
      const sibling = book === "association" ? "study-circle" : "association";
      const accounts = (await request(api(book, "accounts", "&approved=true")))
        .accounts;
      const account = (kind: string) =>
        accounts.find((row: Data) => row.code === `S1-${kind}`);
      const bank = account("asset"),
        income = account("income"),
        expense = account("expense");
      assert.ok(bank && income && expense);
      const eventId = randomUUID(),
        sourceId = randomUUID();
      const label = `Synthetic Slice 2 receipt ${book}`;
      await db.query(
        "INSERT INTO tpa.events(id,title,description,location,starts_at,ends_at,capacity,updated_by) VALUES($1,$2,'','',now(),now()+interval '1 hour',10,$3)",
        [eventId, `Synthetic Slice 2 event ${book}`, users[0]],
      );
      await db.query(
        "INSERT INTO tpa.finance_entries(id,event_id,kind,source,label,amount_paise,entry_date,status,created_by,reviewed_by) VALUES($1,$2,'receipt','admin',$3,73250,'2027-08-14','approved',$4,$5)",
        [sourceId, eventId, label, users[0], users[1]],
      );
      // Unassigned sources must be visible before an ownership request exists.
      const unassigned = await request(
        api(book, "sources", `&event=${eventId}`),
      );
      assert.equal(unassigned.candidates.length, 1);
      assert.equal(unassigned.requests.length, 0);
      await preparer.goto(url(book, "Events"));
      const register = preparer.getByRole("region", {
        name: "Event source register",
      });
      await register.getByLabel("Find an event or source").fill(label);
      await expect(register).toContainText("Unassigned");
      await register
        .getByRole("button", { name: `Continue source ${label}`, exact: true })
        .click();
      await expect(sources(preparer)).toContainText(
        "Showing one source record",
      );
      await sources(preparer)
        .getByLabel("Source to assign", { exact: true })
        .selectOption(`finance_entry:${sourceId}`);
      await sources(preparer)
        .getByLabel("Ownership / operational review reason")
        .fill("Synthetic Slice 2 explicit ownership");
      await sources(preparer)
        .getByRole("button", {
          name: "Propose ownership in these books",
          exact: true,
        })
        .click();
      await expect(sources(preparer).getByRole("status")).toContainText(
        "saved",
      );
      const sourceUrl = preparer.url();
      await reviewer.goto(sourceUrl);
      await sources(reviewer)
        .getByRole("button", { name: "Approve ownership", exact: true })
        .click();
      await expect(sources(reviewer).getByRole("status")).toContainText(
        "saved",
      );
      const hidden = await request(
        api(sibling, "sources", `&event=${eventId}`),
      );
      assert.equal(hidden.candidates.length, 0);
      await preparer.reload();
      await choose(
        preparer,
        "Source settlement / counterparty account",
        bank.name,
      );
      await choose(preparer, "Source classification account", income.name);
      // Mappings are unsaved work and must survive a rejected navigation.
      await preparer
        .getByRole("navigation", { name: "Ledger modules" })
        .getByRole("button", { name: "Reports", exact: true })
        .click();
      await expect(preparer.getByRole("alertdialog")).toBeVisible();
      await preparer.getByRole("button", { name: /Keep editing/i }).click();
      await sources(preparer)
        .getByRole("button", { name: "Prepare source voucher", exact: true })
        .click();
      await expect(
        sources(preparer).getByRole("button", {
          name: "Open linked voucher",
          exact: true,
        }),
      ).toBeVisible();
      const owned = (await request(api(book, "sources", `&source=${sourceId}`)))
        .requests[0];
      const prepared = (await request(api(book, "sources"))).vouchers.find(
        (v: Data) => v.source_receipt_id,
      );
      assert.ok(prepared);
      await sources(preparer)
        .getByRole("button", { name: "Open linked voucher", exact: true })
        .click();
      await expect(queue(preparer)).toContainText(label);
      const id = new URL(preparer.url()).searchParams.get("ledgerSearch")!;
      assert.match(id, /^[0-9a-f-]{36}$/);
      const once = await request(api(book, "sources"), {
        action: "prepare",
        id: owned.id,
        settlementAccountId: bank.id,
        classificationAccountId: income.id,
      });
      assert.equal(
        once.id,
        id,
        "A retry must reuse the existing source voucher",
      );
      await queue(preparer)
        .getByRole("button", { name: "Submit voucher", exact: true })
        .click();
      await expect(queue(preparer).getByRole("status")).toContainText(
        "submitted",
      );
      await voucher(reviewer, book, id);
      await queue(reviewer)
        .getByLabel("Review reason", { exact: true })
        .fill("Synthetic Slice 2 clarify narration");
      await queue(reviewer)
        .getByRole("button", { name: "Return voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText(
        "returned",
      );
      await preparer.reload();
      await queue(preparer)
        .getByRole("button", { name: "Edit voucher", exact: true })
        .click();
      const editor = preparer.getByRole("region", {
        name: "Book voucher preparation",
      });
      await editor
        .getByLabel("Narration", { exact: true })
        .fill(label + " corrected");
      await editor
        .getByRole("button", { name: "Preview voucher entries", exact: true })
        .click();
      await expect(editor.getByLabel("Debit and credit totals")).toContainText(
        "732.50",
      );
      await editor
        .getByRole("button", { name: "Save voucher draft", exact: true })
        .click();
      await expect(editor).toHaveCount(0);
      await queue(preparer)
        .getByRole("button", { name: "Submit voucher", exact: true })
        .click();
      await expect(queue(preparer).getByRole("status")).toContainText(
        "submitted",
      );
      await reviewer.reload();
      await queue(reviewer)
        .getByRole("button", { name: "Approve voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText(
        "Approved",
      );
      await queue(reviewer)
        .getByRole("button", { name: "Post voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText("posted");
      const record = (await request(api(book, "vouchers", `&q=${id}`)))
        .vouchers;
      assert.equal(record.length, 1);
      assert.equal(record[0].origin.source_id, sourceId);
      assert.equal(
        (await request(api(sibling, "vouchers", `&q=${id}`))).vouchers.length,
        0,
      );
      const range = "&from=2027-08-14&to=2027-08-14";
      const overview = await request(api(book, "overview", range));
      assert.equal(
        overview.events.find((row: Data) => row.id === eventId).income_paise,
        "73250",
      );
      assert.deepEqual(
        overview.totals,
        (await request(api(book, "reports", range))).totals,
      );
      const local = financePools[book].pool;
      assert.equal(
        (
          await local.query(
            "SELECT count(*)::int n FROM tpa.finance_book_source_receipts WHERE source_id=$1",
            [sourceId],
          )
        ).rows[0].n,
        1,
      );
      assert.equal(
        (
          await local.query(
            "SELECT count(*)::int n FROM tpa.finance_book_vouchers WHERE source_receipt_id=$1",
            [record[0].source_receipt_id],
          )
        ).rows[0].n,
        1,
      );
      await queue(reviewer)
        .getByRole("button", { name: "View source trail", exact: true })
        .click();
      await expect(sources(reviewer)).toContainText("Voucher · posted");
      await reviewer.screenshot({
        path: `${output}/slice2-${book}-source-desktop.png`,
        fullPage: true,
      });
      await expect(
        sources(reviewer).getByRole("heading", {
          name: "Import mappings",
          exact: true,
        }),
      ).toHaveCount(0);
      await sources(reviewer)
        .getByRole("button", { name: "Open linked voucher", exact: true })
        .click();
      await queue(reviewer)
        .getByRole("button", { name: "Reconcile in reports", exact: true })
        .click();
      const excel = reviewer.getByRole("link", {
        name: "Download Excel report",
        exact: true,
      });
      const download = reviewer.waitForEvent("download");
      await excel.click();
      const file = await download;
      assert.equal(await file.failure(), null);
      await file.saveAs(`${output}/slice2-${book}-report.xlsx`);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.readFile(`${output}/slice2-${book}-report.xlsx`);
      assert.ok(workbook.worksheets.length > 0);
      const htmlDownload = reviewer.waitForEvent("download");
      await reviewer
        .getByRole("link", {
          name: "Download printable HTML statements",
          exact: true,
        })
        .click();
      const htmlFile = await htmlDownload;
      assert.equal(await htmlFile.failure(), null);
      await htmlFile.saveAs(`${output}/slice2-${book}-report.html`);
      const report = await request(api(book, "reports", range));
      const html = await readFile(
        `${output}/slice2-${book}-report.html`,
        "utf8",
      );
      assert.ok(html.includes(report.entity));
      await switchLedgerBook(reviewer, sibling);
      await expect(reviewer.getByLabel("From", { exact: true })).toHaveValue(
        "",
      );
      await expect(reviewer.getByLabel("To", { exact: true })).toHaveValue("");
      await expect
        .poll(() => new URL(reviewer.url()).searchParams.get("book"))
        .toBe(sibling);
      assert.equal(
        new URL(reviewer.url()).searchParams.get("ledgerSearch"),
        null,
      );
      pass(
        `${book}: browser event/source → independent ownership → retry-safe draft → return/correct → review/post; one receipt/voucher, exact overview/report and Excel export, sibling excluded`,
      );

      // Reviewed reversal retains the original source trail and nets the event.
      await voucher(preparer, book, id);
      await queue(preparer)
        .getByLabel("Review reason", { exact: true })
        .fill("Synthetic Slice 2 event cancellation");
      await queue(preparer)
        .getByLabel("Reversal date", { exact: true })
        .fill("2027-08-15");
      await queue(preparer)
        .getByRole("button", { name: "Prepare linked reversal", exact: true })
        .click();
      await expect(
        queue(preparer).getByRole("button", {
          name: "Open linked reversal",
          exact: true,
        }),
      ).toBeVisible();
      const reversal = (await request(api(book, "vouchers"))).vouchers.find(
        (row: Data) => row.reversal_of === id,
      );
      assert.ok(reversal);
      await queue(preparer)
        .getByRole("button", { name: "Open linked reversal", exact: true })
        .click();
      await expect(queue(preparer)).toContainText(
        "Synthetic Slice 2 event cancellation",
      );
      await queue(preparer)
        .getByRole("button", { name: "Submit voucher", exact: true })
        .click();
      await expect(queue(preparer).getByRole("status")).toContainText(
        "submitted",
      );
      await voucher(reviewer, book, reversal.id);
      await queue(reviewer)
        .getByRole("button", { name: "Approve voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText(
        "Approved",
      );
      await queue(reviewer)
        .getByRole("button", { name: "Post voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText("posted");
      await expect(
        queue(reviewer).getByRole("button", {
          name: "View original voucher",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        queue(reviewer).getByRole("button", {
          name: "View source trail",
          exact: true,
        }),
      ).toBeVisible();
      const net = await request(
        api(book, "overview", "&from=2027-08-14&to=2027-08-15"),
      );
      assert.equal(
        net.events.find((row: Data) => row.id === eventId).income_paise,
        "0",
      );
      pass(
        `${book}: browser reviewed reversal retains source/original links and nets event income to zero`,
      );

      // Three independent actors approve evidence; the document opens its composer directly.
      const document = await request(api(book, "documents"), {
        action: "document.create",
        kind: "bill",
        documentDate: "2027-08-16",
        partyId: bank.id,
        narration: `Synthetic Slice 2 bill ${book}`,
        amountPaise: 50000,
        taxPaise: 0,
        postingRequired: true,
      });
      const documentUrl = url(
        book,
        "Vouchers",
        `&ledgerArea=Documents&ledgerRecord=${document.id}`,
      );
      await preparer.goto(documentUrl);
      await preparer
        .getByLabel("Supporting evidence for bill document")
        .setInputFiles({
          name: "slice2-evidence.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.4\nSynthetic Slice 2 evidence\n%%EOF"),
        });
      await preparer
        .getByRole("button", { name: "Attach", exact: true })
        .click();
      await expect(preparer.getByRole("status")).toContainText("attached");
      await preparer
        .getByRole("button", { name: "Submit", exact: true })
        .click();
      await expect(preparer.getByRole("status")).toContainText("submitted");
      await reviewer.goto(documentUrl);
      await reviewer
        .getByRole("button", { name: "Verify", exact: true })
        .click();
      await expect(reviewer.getByRole("status")).toContainText("verified");
      await approver.goto(documentUrl);
      await approver
        .getByRole("button", { name: "Approve", exact: true })
        .click();
      await expect(approver.getByRole("status")).toContainText("approved");
      await preparer.reload();
      await preparer
        .getByRole("button", {
          name: "Prepare voucher with this document",
          exact: true,
        })
        .click();
      await expect(
        preparer.getByLabel("Narration", { exact: true }),
      ).toHaveValue(`Synthetic Slice 2 bill ${book}`);
      await expect(
        preparer.getByLabel("Voucher date", { exact: true }),
      ).toHaveValue("2027-08-16");
      await choose(preparer, "Item ledger 1", expense.name);
      await preparer
        .getByLabel("Description 1", { exact: true })
        .fill("Synthetic Slice 2 documented expense");
      await preparer.getByLabel("Amount INR 1", { exact: true }).fill("500");
      await preparer
        .getByRole("button", { name: "Preview voucher entries", exact: true })
        .click();
      await expect(
        preparer.getByLabel("Debit and credit totals"),
      ).toContainText("500.00");
      await preparer
        .getByRole("button", { name: "Save voucher draft", exact: true })
        .click();
      await preparer
        .getByRole("button", { name: "Continue saved voucher", exact: true })
        .click();
      await queue(preparer)
        .getByRole("button", { name: "Submit voucher", exact: true })
        .click();
      await expect(queue(preparer).getByRole("status")).toContainText(
        "submitted",
      );
      const docVoucher = new URL(preparer.url()).searchParams.get(
        "ledgerSearch",
      )!;
      await voucher(reviewer, book, docVoucher);
      await queue(reviewer)
        .getByRole("button", { name: "Approve voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText(
        "Approved",
      );
      await queue(reviewer)
        .getByRole("button", { name: "Post voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText("posted");
      await expect(
        queue(reviewer).getByRole("button", {
          name: "View supporting document",
          exact: true,
        }),
      ).toBeVisible();
      await reviewer.setViewportSize({ width: 390, height: 844 });
      await reviewer.reload();
      await expect(queue(reviewer)).toContainText("Synthetic Slice 2 bill");
      await reviewer.evaluate(() => window.scrollTo(0, 0));
      await reviewer.screenshot({
        path: `${output}/slice2-${book}-voucher-mobile.png`,
        fullPage: true,
      });
      assert.equal(
        await reviewer.evaluate(
          () => document.documentElement.scrollWidth > innerWidth,
        ),
        false,
      );
      await reviewer.evaluate(() => {
        document.documentElement.dataset.colorMode = "dark";
      });
      await reviewer.waitForTimeout(200);
      const navContrast = await reviewer.evaluate(`(() => {
        const rgb = value => value.match(/[\\d.]+/g).slice(0,3).map(Number);
        const lum = value => {const c=rgb(value).map(n=>{n/=255;return n<=.04045?n/12.92:Math.pow((n+.055)/1.055,2.4)});return c[0]*.2126+c[1]*.7152+c[2]*.0722};
        const background=getComputedStyle(document.querySelector('.staff-shell')).backgroundColor;
        return [...document.querySelectorAll('[aria-label="Transaction views"] button')].map(button=>{const style=getComputedStyle(button);const bg=style.backgroundColor==='rgba(0, 0, 0, 0)'?background:style.backgroundColor;const a=lum(style.color),b=lum(bg);return {text:button.textContent,ratio:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)}});
      })()`);
      await writeFile(
        `${output}/slice2-${book}-nav-contrast.json`,
        JSON.stringify(navContrast, null, 2),
      );
      assert.ok(
        navContrast.every((row: Data) => row.ratio >= 4.5),
        JSON.stringify(navContrast),
      );
      await reviewer.screenshot({
        path: `${output}/slice2-${book}-voucher-mobile-dark.png`,
        fullPage: true,
      });
      await reviewer.evaluate(() => {
        document.documentElement.dataset.colorMode = "light";
      });
      await reviewer.setViewportSize({ width: 1440, height: 1100 });
      await preparer.goto(documentUrl);
      await expect(
        preparer.getByRole("button", {
          name: "Prepare voucher with this document",
          exact: true,
        }),
      ).toHaveCount(0);
      await preparer
        .getByRole("button", { name: "Open linked voucher", exact: true })
        .click();
      await expect(queue(preparer)).toContainText("Synthetic Slice 2 bill");
      assert.equal(
        new URL(preparer.url()).searchParams.get("ledgerSearch"),
        docVoucher,
      );
      const wrongDoc = await request(
        api(sibling, "documents", `&id=${document.id}`),
      );
      assert.equal(wrongDoc.documents.length, 0);
      pass(
        `${book}: browser evidence upload → submit → different verifier/third approver → document-prefilled composer → reviewed posted voucher; exact record isolation and mobile layout`,
      );
      // Imported evidence must return to its retained source, not become an unrelated manual draft.
      const party = (
        await db.query(
          "INSERT INTO tpa.finance_parties(kind,name,created_by) VALUES('supplier',$1,$2) RETURNING id",
          [`Synthetic Slice 2 supplier ${book}`, users[0]],
        )
      ).rows[0].id;
      const original = (
        await db.query(
          "INSERT INTO tpa.finance_documents(kind,document_date,party_id,narration,amount_paise,created_by) VALUES('bill','2027-08-18',$1,$2,25000,$3) RETURNING id",
          [party, `Synthetic Slice 2 imported bill ${book}`, users[0]],
        )
      ).rows[0].id;
      const bytes = Buffer.from("%PDF-1.4\nSynthetic original proof\n%%EOF");
      await db.query(
        "INSERT INTO tpa.finance_document_evidence(document_id,name,content_type,byte_size,payload,uploaded_by) VALUES($1,'original.pdf','application/pdf',$2,$3,$4)",
        [original, bytes.length, bytes, users[0]],
      );
      await db.query(
        "UPDATE tpa.finance_documents SET status='submitted',submitted_at=now(),version=version+1 WHERE id=$1",
        [original],
      );
      await db.query(
        "UPDATE tpa.finance_documents SET status='verified',verified_by=$2,verified_at=now(),version=version+1 WHERE id=$1",
        [original, users[1]],
      );
      await db.query(
        "UPDATE tpa.finance_documents SET status='approved',approved_by=$2,approved_at=now(),version=version+1 WHERE id=$1",
        [original, users[4]],
      );
      const originalOwned = await request(api(book, "sources"), {
        action: "propose",
        sourceKind: "finance_document",
        sourceId: original,
        postingRequired: true,
        reason: "Synthetic Slice 2 imported evidence ownership",
      });
      await request(
        api(book, "sources"),
        { action: "approve", id: originalOwned.id, version: 2 },
        1,
      );
      const importedSourceUrl = url(
        book,
        "Vouchers",
        `&ledgerArea=Sources%20%26%20ownership&ledgerRecord=${original}`,
      );
      await preparer.goto(importedSourceUrl);
      await choose(
        preparer,
        "Imported document counterparty account",
        bank.name,
      );
      await sources(preparer)
        .getByRole("button", {
          name: "Import document and evidence",
          exact: true,
        })
        .click();
      await sources(preparer)
        .getByRole("button", { name: "Open linked document", exact: true })
        .click();
      const importedDocumentUrl = preparer.url();
      await expect(
        preparer.getByRole("region", { name: "Finance document workspace" }),
      ).toContainText("Synthetic Slice 2 imported bill");
      await preparer
        .getByRole("button", { name: "Submit", exact: true })
        .click();
      await expect(preparer.getByRole("status")).toContainText("submitted");
      await reviewer.goto(importedDocumentUrl);
      await reviewer
        .getByRole("button", { name: "Verify", exact: true })
        .click();
      await expect(reviewer.getByRole("status")).toContainText("verified");
      await approver.goto(importedDocumentUrl);
      await approver
        .getByRole("button", { name: "Approve", exact: true })
        .click();
      await expect(approver.getByRole("status")).toContainText("approved");
      await preparer.reload();
      await expect(
        preparer.getByRole("button", {
          name: "Prepare voucher with this document",
          exact: true,
        }),
      ).toHaveCount(0);
      await preparer
        .getByRole("button", {
          name: "Continue through source trail",
          exact: true,
        })
        .click();
      await expect(sources(preparer)).toContainText(
        "Imported document: approved",
      );
      await choose(
        preparer,
        "Source settlement / counterparty account",
        bank.name,
      );
      await choose(preparer, "Source classification account", expense.name);
      await sources(preparer)
        .getByRole("button", { name: "Prepare source voucher", exact: true })
        .click();
      await sources(preparer)
        .getByRole("button", { name: "Open linked voucher", exact: true })
        .click();
      const importedVoucher = new URL(preparer.url()).searchParams.get(
        "ledgerSearch",
      )!;
      await queue(preparer)
        .getByRole("button", { name: "Submit voucher", exact: true })
        .click();
      await expect(queue(preparer).getByRole("status")).toContainText(
        "submitted",
      );
      await voucher(reviewer, book, importedVoucher);
      await queue(reviewer)
        .getByRole("button", { name: "Approve voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText(
        "Approved",
      );
      await queue(reviewer)
        .getByRole("button", { name: "Post voucher", exact: true })
        .click();
      await expect(queue(reviewer).getByRole("status")).toContainText("posted");
      await expect(
        queue(reviewer).getByRole("button", {
          name: "View supporting document",
          exact: true,
        }),
      ).toHaveCount(1);
      await queue(reviewer)
        .getByRole("button", { name: "View supporting document", exact: true })
        .click();
      await reviewer
        .getByText("Details and audit trail", { exact: true })
        .click();
      const proof = reviewer.getByRole("link", {
        name: /^original\.pdf/,
      });
      const proofPath = await proof.getAttribute("href");
      assert.ok(proofPath);
      const proofResult = await fetch(base + proofPath, {
        headers: { cookie: "better-auth.session_token=" + cookies[1] },
      });
      assert.equal(proofResult.status, 200);
      assert.deepEqual(Buffer.from(await proofResult.arrayBuffer()), bytes);
      const denied = await fetch(
        base + proofPath.replace(`book=${book}`, `book=${sibling}`),
        { headers: { cookie: "better-auth.session_token=" + cookies[1] } },
      );
      assert.equal(denied.status, 404);
      pass(
        `${book}: browser imported document/evidence → three-actor review → retained source → voucher posting → original proof; sibling evidence denied`,
      );
      // Synthetic dated policy only: this exercises mechanics, not statutory advice.
      const policy = await request(api(book, "configuration"), {
        action: "save",
        version: 0,
        kind: "tds",
        effectiveFrom: "2027-09-01",
        payload: {
          enabled: true,
          gstApplicable: true,
          cgstRateBps: 900,
          sgstRateBps: 900,
          igstRateBps: 1800,
          sections: [
            {
              section: "QA-ONLY",
              legacySection: "",
              name: "Synthetic confirmed withholding",
              rateBps: 500,
              individualRateBps: 500,
              periodLimitPaise: 0,
              billLimitPaise: 0,
              period: "bill",
              source: "Synthetic QA fixture, not accounting instructions",
            },
          ],
        },
      });
      await request(api(book, "configuration"), {
        action: "submit",
        id: policy.id,
        version: 1,
      });
      await request(
        api(book, "configuration"),
        { action: "approve", id: policy.id, version: 2 },
        1,
      );
      const taxAccounts: Data = {};
      for (const [key, kind] of [
        ["cgst", "asset"],
        ["sgst", "asset"],
        ["withholding", "liability"],
      ]) {
        const master = await request(api(book, "accounts"), {
          action: "save",
          version: 0,
          code: `S2-${key}`,
          name: `Synthetic Slice 2 ${key}`,
          class: kind,
          groupName: "Synthetic tax QA",
          tags: ["slice2"],
          details: {},
        });
        await request(api(book, "accounts"), {
          action: "submit",
          id: master.id,
          version: 1,
        });
        await request(
          api(book, "accounts"),
          { action: "approve", id: master.id, version: 2 },
          1,
        );
        taxAccounts[key] = master;
      }
      for (const mode of ["split", "igst"]) {
        await preparer.goto(url(book, "Vouchers", "&ledgerArea=Entry"));
        const composer = preparer.getByRole("region", {
          name: "Book voucher preparation",
        });
        await composer
          .getByLabel("Voucher date", { exact: true })
          .fill("2027-09-05");
        await composer
          .getByLabel("Narration", { exact: true })
          .fill(`Synthetic Slice 2 ${mode} tax ${book}`);
        await choose(preparer, "Vendor / cash / bank search", bank.name);
        await choose(preparer, "Item ledger 1", expense.name);
        await composer
          .getByLabel("Description 1", { exact: true })
          .fill("Synthetic taxable expense");
        await composer.getByLabel(/^Include GST components/).selectOption(mode);
        await composer
          .getByLabel(/^Item amounts/)
          .selectOption(mode === "igst" ? "true" : "false");
        await composer
          .getByLabel("Amount INR 1", { exact: true })
          .fill(mode === "igst" ? "118.53" : "100.45");
        await composer.getByLabel("GST % 1", { exact: true }).fill("18");
        await composer
          .getByLabel(/^Input GST treatment/)
          .selectOption(mode === "split" ? "true" : "false");
        if (mode === "split") {
          await choose(preparer, "CGST account", "Synthetic Slice 2 cgst");
          await choose(
            preparer,
            "SGST / UTGST account",
            "Synthetic Slice 2 sgst",
          );
        }
        await composer
          .getByLabel("Confirmed withholding INR", { exact: true })
          .fill("5");
        await choose(
          preparer,
          "Withholding account",
          "Synthetic Slice 2 withholding",
        );
        await composer
          .getByLabel("Confirmed withholding basis", { exact: true })
          .fill(
            "Synthetic externally confirmed amount; no automatic threshold calculation",
          );
        await composer
          .getByLabel(/^Round voucher total/)
          .selectOption("nearest");
        await choose(preparer, "Rounding adjustment account", expense.name);
        await composer
          .getByRole("button", { name: "Preview voucher entries", exact: true })
          .click();
        await expect(
          composer.getByRole("region", { name: "Final voucher review" }),
        ).toContainText("Total INR 119.00; GST INR 18.08");
        await expect(
          composer.getByLabel("Debit and credit totals"),
        ).toContainText("119.00");
        await preparer.evaluate(() => window.scrollTo(0, 0));
        await preparer.waitForTimeout(200);
        await preparer.screenshot({
          path: `${output}/slice2-${book}-${mode}-tax-preview.png`,
          fullPage: true,
        });
        await preparer.setViewportSize({ width: 390, height: 844 });
        assert.equal(
          await preparer.evaluate(
            () => document.documentElement.scrollWidth > innerWidth,
          ),
          false,
        );
        await preparer.screenshot({
          path: `${output}/slice2-${book}-${mode}-tax-mobile.png`,
          fullPage: true,
        });
        await preparer.setViewportSize({ width: 1440, height: 1100 });
        await composer
          .getByRole("button", { name: "Save voucher draft", exact: true })
          .click();
        await composer
          .getByRole("button", { name: "Continue saved voucher", exact: true })
          .click();
        const taxId = new URL(preparer.url()).searchParams.get("ledgerSearch")!;
        await queue(preparer)
          .getByRole("button", { name: "Submit voucher", exact: true })
          .click();
        await expect(queue(preparer).getByRole("status")).toContainText(
          "submitted",
        );
        await voucher(reviewer, book, taxId);
        await queue(reviewer)
          .getByRole("button", { name: "Approve voucher", exact: true })
          .click();
        await expect(queue(reviewer).getByRole("status")).toContainText(
          "Approved",
        );
        await queue(reviewer)
          .getByRole("button", { name: "Post voucher", exact: true })
          .click();
        await expect(queue(reviewer).getByRole("status")).toContainText(
          "posted",
        );
        const saved = (await request(api(book, "vouchers", `&q=${taxId}`)))
          .vouchers[0];
        assert.equal(saved.calculation.totalPaise, 11900);
        assert.equal(saved.calculation.taxPaise, 1808);
        assert.equal(saved.payload.withholdingPaise, 500);
        assert.equal(saved.policy_snapshot.id, policy.id);
        assert.equal(
          saved.calculation.lines.reduce(
            (sum: number, line: Data) =>
              sum + line.debitPaise - line.creditPaise,
            0,
          ),
          0,
        );
      }
      const taxRange = "&from=2027-09-05&to=2027-09-05";
      const taxOverview = await request(api(book, "overview", taxRange));
      assert.deepEqual(
        taxOverview.totals,
        (await request(api(book, "reports", taxRange))).totals,
      );
      assert.equal(taxOverview.totals.expensePaise, "21992");
      pass(
        `${book}: browser exclusive split GST with input tax and inclusive IGST in expense cost, confirmed withholding and rounding → preview/save/review/post with exact policy snapshots and balanced lines`,
      );
    }
    assert.deepEqual(errors, []);
  } catch (error) {
    for (const [index, actor] of actors.entries()) {
      await actor.page
        .screenshot({
          path: `${output}/slice2-failure-${index}.png`,
          fullPage: true,
        })
        .catch(() => {});
      await writeFile(
        `${output}/slice2-failure-${index}.txt`,
        await actor.page
          .locator("body")
          .innerText()
          .catch(() => "Unavailable"),
      );
    }
    throw error;
  } finally {
    for (const actor of actors) await actor.context.close();
  }
}

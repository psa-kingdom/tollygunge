import {
  masterProfileFields,
  masterProfileGroups,
  masterDetails,
} from "@/domain/ledger-master-profile";
import { ledgerTransaction as transaction } from "@/lib/finance-database";
import ExcelJS from "exceljs";
import { hasPermission } from "@/domain/access";
import { readMasterWorkbook } from "@/lib/ledger-master-workbook";
import { boundedBody } from "@/domain/request-body";
import { uuid } from "@/domain/operations";
import {
  ledgerContext,
  ledgerInput,
  ledgerHistory,
} from "@/lib/ledger-book-api";
import { operation, jsonBody, OperationError } from "@/lib/operation-api";
const headers = [
  "Code",
  "Name",
  "Class",
  "Group",
  "Tags",
  "Address",
  "GSTIN",
  "PAN",
];
const profileColumns = [
  ...masterProfileFields.map((field) => ({
    label: field.label,
    key: field.key,
  })),
  ...masterProfileGroups
    .filter((group) => group.flag)
    .map((group) => ({ label: group.name + " applicable", key: group.flag! })),
];
type ImportRow = {
  sourceSheet?: string;
  profile?: Record<string, string>;
  row: number;
  code: string;
  name: string;
  class: string;
  group: string;
  tags: string[];
  address: string;
  gstin: string;
  pan: string;
  error?: string;
};
export async function GET(request: Request) {
  let download: Response | undefined;
  const response = await operation(async () => {
    const { book } = await ledgerContext(request);
    const workbook = new ExcelJS.Workbook(),
      sheet = workbook.addWorksheet("Masters");
    const full = new URL(request.url).searchParams.get("profile") === "true";
    const titles = full
      ? [...headers, ...profileColumns.map((field) => field.label)]
      : headers;
    sheet.addRow(titles);
    titles.forEach((title, index) => {
      const field = masterProfileFields.find((f) => f.label === title);
      if (field?.options)
        sheet.getCell(1, index + 1).note =
          "Allowed values: " + field.options.join("; ");
    });
    sheet.columns.forEach((column) => {
      column.width = 26;
    });
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    const bytes = await workbook.xlsx.writeBuffer();
    download = new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${book}-master-template.xlsx"`,
        "Cache-Control": "private, no-store",
      },
    });
    return {};
  });
  return download ?? response;
}
export async function POST(request: Request) {
  return operation(async () => {
    const { actor, book } = await ledgerContext(request, true);
    if (
      !hasPermission(actor.roles, "accounting:configure") &&
      !hasPermission(actor.roles, "accounting:prepare")
    )
      throw new OperationError("Access denied.", 403);
    if (
      (request.headers.get("content-type") || "").startsWith(
        "multipart/form-data",
      )
    ) {
      let form: FormData;
      try {
        const bytes = await boundedBody(request, 2 * 1024 * 1024 + 10000);
        form = await new Response(bytes as unknown as BodyInit, {
          headers: { "content-type": request.headers.get("content-type")! },
        }).formData();
      } catch {
        throw new OperationError("Choose a workbook up to 2 MB.");
      }
      const file = form.get("file");
      if (
        !(file instanceof File) ||
        file.size > 2 * 1024 * 1024 ||
        !/\.(xlsx|csv)$/i.test(file.name)
      )
        throw new OperationError(
          "Choose an XLSX or CSV master file up to 2 MB.",
        );
      const parsed = await (async () => {
        try {
          return await readMasterWorkbook(
            new Uint8Array(await file.arrayBuffer()),
            file.name,
          );
        } catch (error) {
          throw new OperationError((error as Error).message);
        }
      })();
      const cells = parsed.cells;
      if (
        !parsed.legacyRows &&
        (cells.length < 2 ||
          cells.length > 501 ||
          headers.some((header, index) => cells[0][index]?.trim() !== header) ||
          cells[0]
            .slice(headers.length)
            .some(
              (label) => !profileColumns.some((field) => field.label === label),
            ) ||
          new Set(cells[0]).size !== cells[0].length)
      )
        throw new OperationError(
          "Use the master template with 1–500 data rows and unchanged column headings.",
        );
      return transaction(book, async (db) => {
        const codes = new Set<string>();
        const existing = new Set(
          (
            await db.query(
              "SELECT code FROM tpa.finance_book_accounts WHERE book_id=$1",
              [book],
            )
          ).rows.map((row) => row.code),
        );
        const existingNames = parsed.legacyRows
          ? new Set(
              (
                await db.query(
                  "SELECT lower(btrim(name)) AS name FROM tpa.finance_book_accounts WHERE book_id=$1",
                  [book],
                )
              ).rows.map((row) => row.name),
            )
          : new Set<string>();
        const rows: ImportRow[] =
          parsed.legacyRows?.map((row) => {
            if (
              codes.has(row.code) ||
              existing.has(row.code) ||
              existingNames.has(row.name.trim().toLowerCase())
            )
              row.error ||=
                "An existing or repeated master matches this source row. Review the existing master instead of importing a duplicate.";
            if (
              row.group.length > 120 ||
              row.address.length > 1000 ||
              row.gstin.length > 160 ||
              row.pan.length > 160
            )
              row.error ||=
                "One or more master fields exceed the supported length.";
            codes.add(row.code);
            return row;
          }) ??
          cells.slice(1).map((values, index) => {
            const [
              code = "",
              name = "",
              kind = "",
              group = "",
              tags = "",
              address = "",
              gstin = "",
              pan = "",
            ] = values.map((value) => value.trim());
            const row: ImportRow = {
              row: cells.sourceRows?.[index + 1] ?? index + 2,
              code,
              name,
              class: kind,
              group,
              tags: tags
                .split(",")
                .map((value) => value.trim())
                .filter(Boolean),
              address,
              gstin,
              pan,
            };
            const error =
              cells.cellErrors?.[row.row] ||
              (!code || code.length > 32
                ? "Enter a code up to 32 characters."
                : !name || name.length > 160
                  ? "Enter a name up to 160 characters."
                  : ![
                        "asset",
                        "liability",
                        "fund",
                        "income",
                        "expense",
                      ].includes(kind)
                    ? "Choose asset, liability, fund, income or expense."
                    : codes.has(code) || existing.has(code)
                      ? "Duplicate code in this workbook or these books."
                      : group.length > 120 ||
                          row.tags.length > 30 ||
                          row.tags.some((tag) => tag.length > 60) ||
                          address.length > 1000 ||
                          gstin.length > 160 ||
                          pan.length > 160
                        ? "One or more master details exceed the supported length."
                        : undefined);
            try {
              const extra: Record<string, string> = {};
              for (const [i, label] of cells[0]
                .slice(headers.length)
                .entries()) {
                const field = profileColumns.find((f) => f.label === label)!;
                const v = values[headers.length + i]?.trim() || "";
                if (v)
                  extra[field.key] = masterProfileGroups.some(
                    (g) => g.flag === field.key,
                  )
                    ? /^(yes|true|1)$/i.test(v)
                      ? "true"
                      : /^(no|false|0)$/i.test(v)
                        ? "false"
                        : v
                    : v;
              }
              row.profile = masterDetails(extra);
            } catch (e) {
              row.error = (e as Error).message;
            }
            codes.add(code);
            if (error) row.error = error;
            return row;
          });
        const valid = rows.every((row) => !row.error);
        const saved = (
          await db.query(
            "INSERT INTO tpa.finance_book_imports(book_id,created_by,source_name,rows,valid) VALUES($1,$2,$3,$4,$5) RETURNING id",
            [
              book,
              actor.id,
              file.name.slice(0, 160),
              JSON.stringify(rows),
              valid,
            ],
          )
        ).rows[0];
        return { id: saved.id, rows, valid, mapping: parsed.mapping ?? [] };
      });
    }
    const body = (await jsonBody(request)) as Record<string, unknown>;
    if (body.action !== "commit")
      throw new OperationError("Choose preview or commit.");
    return transaction(book, async (db) => {
      const batch = (
        await db.query(
          "SELECT * FROM tpa.finance_book_imports WHERE book_id=$1 AND id=$2 FOR UPDATE",
          [book, ledgerInput(() => uuid(body.id))],
        )
      ).rows[0];
      if (!batch)
        throw new OperationError(
          "Import preview not found in these books.",
          404,
        );
      if (batch.created_by !== actor.id)
        throw new OperationError(
          "Only the preparer can commit this preview.",
          403,
        );
      if (!batch.valid)
        throw new OperationError(
          "Correct the workbook errors and preview again.",
          409,
        );
      if (batch.status === "committed")
        return { id: batch.id, status: "committed", alreadyCommitted: true };
      for (const row of batch.rows as ImportRow[]) {
        const saved = (
          await db.query(
            `INSERT INTO tpa.finance_book_accounts(book_id,code,name,class,group_name,tags,details,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
            [
              book,
              row.code,
              row.name,
              row.class,
              row.group,
              row.tags,
              {
                ...row.profile,
                address: row.address,
                gstin: row.gstin,
                pan: row.pan,
              },
              actor.id,
            ],
          )
        ).rows[0];
        await ledgerHistory(
          db,
          book,
          "account",
          saved.id,
          "imported",
          actor.id,
          1,
          `Import ${batch.id}, row ${row.row}`,
          saved,
        );
      }
      await db.query(
        "UPDATE tpa.finance_book_imports SET status='committed',committed_at=now() WHERE book_id=$1 AND id=$2",
        [book, batch.id],
      );
      return { id: batch.id, status: "committed", count: batch.rows.length };
    });
  });
}

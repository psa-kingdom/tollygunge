import "server-only";
import ExcelJS from "exceljs";
import { createHash } from "node:crypto";
import { importCells, type ImportCells } from "@/domain/onboarding-import";
import {
  legacyMasterRows,
  legacyMasterMapping,
  referenceColumnKey,
  type LegacyMasterSheet,
  type LegacyMasterRow,
} from "@/domain/ledger-legacy-master";
const standardHeaders = [
  "Code",
  "Name",
  "Class",
  "Group",
  "Tags",
  "Address",
  "GSTIN",
  "PAN",
];

/** The original HTML workbooks include Instructions and hidden Lists sheets. */
export async function readMasterWorkbook(
  bytes: Uint8Array,
  filename: string,
): Promise<{
  cells: ImportCells;
  legacyRows?: LegacyMasterRow[];
  mapping?: {
    sheet: string;
    columns: ReturnType<typeof legacyMasterMapping>;
  }[];
}> {
  let probe: ImportCells | undefined;
  try {
    probe = await importCells(bytes, filename, { rowErrors: true });
  } catch (cause) {
    // importCells has already bounded ZIP expansion before this specific check.
    if ((cause as Error).message !== "Use one worksheet.") throw cause;
  }
  if (
    probe &&
    standardHeaders.every(
      (header, index) => probe![0]?.[index]?.trim() === header,
    )
  )
    return { cells: probe };
  const sheets: LegacyMasterSheet[] = [];
  if (filename.toLowerCase().endsWith(".csv")) {
    if (!probe) throw Error("The CSV file could not be read.");
    sheets.push({
      name: filename.replace(/\.[^.]+$/, ""),
      rows: probe,
      sourceRows: probe.sourceRows,
      errors: probe.cellErrors,
    });
  } else {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      Buffer.from(bytes) as unknown as Parameters<typeof workbook.xlsx.load>[0],
    );
    for (const sheet of workbook.worksheets) {
      if (
        sheet.name === "Instructions" ||
        (sheet.name === "Lists" && sheet.state !== "visible")
      )
        continue;
      if (sheet.rowCount > 501 || sheet.columnCount > 100)
        throw Error(
          `Worksheet ${sheet.name} exceeds 500 data rows or 100 columns.`,
        );
      const rows: string[][] = [],
        sourceRows: number[] = [],
        errors: Record<number, string> = {};
      const headings: string[] = [];
      sheet.eachRow((row, rowNumber) => {
        const values: string[] = [];
        row.eachCell({ includeEmpty: true }, (cell, column) => {
          const value = cell.value;
          if (
            cell.type === ExcelJS.ValueType.Formula ||
            (value &&
              typeof value === "object" &&
              ("formula" in value || "sharedFormula" in value))
          ) {
            errors[rowNumber] =
              "Formula cells are not accepted. Supply reviewed values.";
            values[column - 1] = "";
            return;
          }
          const key =
            rowNumber === 1
              ? undefined
              : referenceColumnKey(headings[column - 1] ?? "");
          if (value instanceof Date) {
            if (key && /date|valid|openingDue/i.test(key))
              values[column - 1] = value.toISOString().slice(0, 10);
            else {
              errors[rowNumber] =
                "An Excel date is in a non-date field. Store identifiers as text.";
              values[column - 1] = "";
            }
          } else if (
            typeof value === "boolean" ||
            cell.type === ExcelJS.ValueType.Error
          ) {
            errors[rowNumber] =
              "Use text Yes/No rather than Boolean or error cells.";
            values[column - 1] = String(value);
          } else if (typeof value === "number" && /%/.test(cell.numFmt))
            values[column - 1] = String(Math.round(value * 10000) / 100);
          else if (value && typeof value === "object") {
            values[column - 1] =
              "richText" in value
                ? value.richText.map((part) => part.text).join("")
                : "text" in value
                  ? String(value.text)
                  : "";
          } else values[column - 1] = String(value ?? "");
        });
        if (rowNumber === 1) headings.push(...values);
        if (values.some((value) => value.trim())) {
          rows.push(
            Array.from(
              { length: Math.max(values.length, headings.length) },
              (_, i) => values[i] ?? "",
            ),
          );
          sourceRows.push(rowNumber);
        }
      });
      if (rows.length > 1)
        sheets.push({ name: sheet.name, rows, sourceRows, errors });
    }
  }
  if (!sheets.length) throw Error("No filled master worksheets were found.");
  const legacyRows = sheets.flatMap((sheet) =>
    legacyMasterRows(
      sheet,
      (role, name) =>
        "LEG-" +
        createHash("sha256")
          .update(role + ":" + name.normalize("NFC").trim().toLowerCase())
          .digest("hex")
          .slice(0, 20),
    ),
  );
  if (legacyRows.length > 500)
    throw Error("Import at most 500 master rows across all worksheets.");
  return {
    cells: [] as ImportCells,
    legacyRows,
    mapping: sheets.map((sheet) => ({
      sheet: sheet.name,
      columns: legacyMasterMapping(sheet),
    })),
  };
}

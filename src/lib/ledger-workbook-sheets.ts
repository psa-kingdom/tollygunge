import "server-only";
import ExcelJS from "exceljs";
import { importCells, type ImportCells } from "@/domain/onboarding-import";
export async function ledgerWorkbookSheets(
  bytes: Uint8Array,
  filename: string,
) {
  let probe: ImportCells | undefined;
  try {
    probe = await importCells(bytes, filename, { rowErrors: true });
  } catch (cause) {
    if ((cause as Error).message !== "Use one worksheet.") throw cause;
  }
  if (/\.csv$/i.test(filename))
    return [{ name: filename.replace(/\.[^.]+$/, ""), rows: probe! }];
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(
    Buffer.from(bytes) as unknown as Parameters<typeof wb.xlsx.load>[0],
  );
  const result: { name: string; rows: ImportCells }[] = [];
  let total = 0;
  for (const sheet of wb.worksheets) {
    if (/^instructions$/i.test(sheet.name) || sheet.state !== "visible")
      continue;
    if (sheet.rowCount > 501 || sheet.columnCount > 100)
      throw Error("Use up to 500 data rows and 100 columns per worksheet.");
    const single = new ExcelJS.Workbook();
    const out = single.addWorksheet(sheet.name);
    sheet.eachRow((row, n) => {
      const target = out.getRow(n);
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        target.getCell(c).value = cell.value;
        target.getCell(c).numFmt = cell.numFmt;
      });
    });
    const rows = await importCells(
      new Uint8Array(await single.xlsx.writeBuffer()),
      "sheet.xlsx",
      { rowErrors: true },
    );
    total += rows.length - 1;
    if (total > 500)
      throw Error("Use up to 500 data rows across the workbook.");
    result.push({ name: sheet.name, rows });
  }
  if (!result.length) throw Error("No visible data worksheets found.");
  return result;
}

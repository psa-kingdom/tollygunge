export const eventSheetMarker = "TPA event export";
export function eventSheetContext(key: string, title: string, start: string, end: string) {
  return [eventSheetMarker, key, title, start, end, "Times in IST", "Edit records below; keep this event heading"];
}
export function eventSheetData<T extends string[][] & { sourceRows?: number[]; cellErrors?: Record<number, string> }>(cells: T, key: string): T {
  if (cells[0]?.[0] !== eventSheetMarker) {
    if (cells.length > 1001) throw Error("Use up to 1,000 data rows.");
    return cells;
  }
  if (cells.length > 1002) throw Error("Use up to 1,000 data rows.");
  if (cells[0][1] !== key) throw Error("This sheet belongs to a different event. Download this event's sheet before importing.");
  // Keep the existing strict header and formula validation; strip only our
  // recognized, event-bound context row. Legacy CSV/XLSX remain accepted.
  const rows = cells.slice(1) as T;
  Object.defineProperties(rows, {
    sourceRows: { value: cells.sourceRows?.slice(1) },
    cellErrors: { value: cells.cellErrors },
  });
  return rows;
}

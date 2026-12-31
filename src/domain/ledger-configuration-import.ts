import { configurationInput } from "./ledger-configuration";
import type { ImportCells } from "./onboarding-import";
export const organisationImportColumns = [
  "Effective from",
  "Organisation name",
  "Address",
  "Entity type",
  "Registration type",
  "Registration number",
  "GSTIN",
  "PAN",
  "TAN",
  "State",
  "Previous turnover year",
  "Previous turnover INR",
  "Turnover source",
];
export const tdsImportColumns = [
  "Effective from",
  "Section",
  "Previous section",
  "Description",
  "Rate bps",
  "Individual rate bps",
  "Period limit paise",
  "Bill limit paise",
  "Period",
  "Source",
];
export type ConfigurationImportRow = {
  row: number;
  effectiveFrom: string;
  payload: Record<string, unknown>;
  error?: string;
};
export function configurationImportRows(
  kind: "company" | "tds",
  cells: ImportCells,
): ConfigurationImportRow[] {
  const columns =
    kind === "company" ? organisationImportColumns : tdsImportColumns;
  const oldOrganisation = kind === "company" && cells[0]?.length === 10;
  const expected = oldOrganisation ? columns.slice(0, 10) : columns;
  if (
    cells.length < 2 ||
    cells.length > 501 ||
    expected.length !== cells[0].length ||
    expected.some((label, index) => cells[0][index]?.trim() !== label)
  )
    throw Error(
      "Use the selected template with unchanged headings and 1–500 data rows.",
    );
  const rows: ConfigurationImportRow[] = [];
  const dates = new Set<string>();
  for (const [index, values] of cells.slice(1).entries()) {
    const rowNumber = cells.sourceRows?.[index + 1] ?? index + 2;
    const v = values.map((value) => value.trim());
    const effectiveFrom = v[0] || "";
    let payload: Record<string, unknown>;
    if (kind === "company")
      payload = Object.fromEntries(
        [
          "name",
          "address",
          "entityType",
          "registrationType",
          "registrationNumber",
          "gstin",
          "pan",
          "tan",
          "state",
          "previousYearTurnoverYear",
          "previousYearTurnover",
          "previousYearTurnoverSource",
        ].map((key, i) => [key, v[i + 1] || ""]),
      );
    else
      payload = {
        enabled: false,
        gstApplicable: false,
        sections: [
          {
            section: v[1],
            legacySection: v[2],
            name: v[3],
            rateBps: Number(v[4]),
            individualRateBps: Number(v[5]),
            periodLimitPaise: Number(v[6]),
            billLimitPaise: Number(v[7]),
            period: v[8],
            source: v[9],
          },
        ],
      };
    let error = cells.cellErrors?.[rowNumber];
    try {
      if (kind === "tds" && [4, 5, 6, 7].some((i) => !/^\d+$/.test(v[i] || "")))
        throw Error(
          "Enter whole-number rates and limits, including explicit zeros.",
        );
      configurationInput(kind, payload, effectiveFrom);
      if (kind === "company" && dates.has(effectiveFrom))
        throw Error("Use one organisation row per effective date.");
    } catch (cause) {
      error = (cause as Error).message;
    }
    dates.add(effectiveFrom);
    rows.push({
      row: rowNumber,
      effectiveFrom,
      payload,
      ...(error ? { error } : {}),
    });
  }
  // Rule rows sharing a date form one reviewed configuration, not competing versions.
  if (kind === "tds")
    for (const date of dates) {
      const matching = rows.filter((row) => row.effectiveFrom === date);
      try {
        configurationInput(
          kind,
          {
            enabled: false,
            gstApplicable: false,
            sections: matching.flatMap(
              (row) => row.payload.sections as unknown[],
            ),
          },
          date,
        );
      } catch (cause) {
        for (const row of matching) row.error ||= (cause as Error).message;
      }
    }
  return rows;
}

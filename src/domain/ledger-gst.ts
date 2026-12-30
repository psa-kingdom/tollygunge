import { percentageToBps } from "./accounting-voucher";
export type GstSupply = {
  supplierState: string;
  placeOfSupply: string;
  supplyType: "domestic" | "sez" | "import" | "export";
};
const states = new Set([
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
  "13",
  "14",
  "15",
  "16",
  "17",
  "18",
  "19",
  "20",
  "21",
  "22",
  "23",
  "24",
  "26",
  "27",
  "29",
  "30",
  "31",
  "32",
  "33",
  "34",
  "35",
  "36",
  "37",
  "38",
  "96",
  "97",
]);
export function gstSupplyInput(raw: unknown): GstSupply | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== "object" || Array.isArray(raw))
    throw Error("Enter the reviewed GST supply facts.");
  const value = raw as Record<string, unknown>;
  if (
    !states.has(String(value.supplierState)) ||
    !states.has(String(value.placeOfSupply))
  )
    throw Error(
      "Enter valid two-digit supplier and place-of-supply GST state codes. Do not infer place of supply from an address.",
    );
  if (
    !["domestic", "sez", "import", "export"].includes(String(value.supplyType))
  )
    throw Error("Choose the GST supply category.");
  return {
    supplierState: String(value.supplierState),
    placeOfSupply: String(value.placeOfSupply),
    supplyType: value.supplyType as GstSupply["supplyType"],
  };
}
export function gstSupplyError(
  mode: "none" | "split" | "igst",
  supply: GstSupply | undefined,
  required = false,
) {
  if (mode === "none") return "";
  if (!supply)
    return required
      ? "Record supplier state, reviewed place of supply and supply category before preparing GST. These facts are not inferred from the organisation's address."
      : "";
  const expected =
    supply.supplyType !== "domestic" ||
    supply.supplierState !== supply.placeOfSupply
      ? "igst"
      : "split";
  return mode === expected
    ? ""
    : `The reviewed supply facts require ${expected === "igst" ? "IGST" : "CGST + SGST / UTGST"}. Correct the GST treatment or supply facts.`;
}
export function approvedGstRates(policy: Record<string, unknown>) {
  const extra = policy.voucherGstRates;
  if (extra !== undefined && (typeof extra !== "string" || extra.length > 160))
    throw Error(
      "Enter approved additional GST rates as percentages separated by commas.",
    );
  return [
    ...new Set([
      Number(policy.igstRateBps),
      ...String(extra || "")
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean)
        .map(percentageToBps),
    ]),
  ];
}

export const financeDocumentKinds = ["invoice","bill","purchase","expense","receipt","payment","contra","credit_note"] as const;
export type FinanceDocumentKind = typeof financeDocumentKinds[number];

export function isFinanceDocumentKind(value: unknown): value is FinanceDocumentKind {
  return typeof value === "string" && financeDocumentKinds.some(kind => kind === value);
}

export function validateFinanceDocument(input: Record<string,unknown>) {
  if (!isFinanceDocumentKind(input.kind)) throw new Error("Choose a document type.");
  const date = String(input.documentDate ?? "");
  const dueDate = input.dueDate ? String(input.dueDate) : null;
  const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value;
  if (!validDate(date) || (dueDate && (!validDate(dueDate) || dueDate < date))) throw new Error("Choose valid document and due dates.");
  const narration = typeof input.narration === "string" ? input.narration.trim() : "";
  if (narration.length < 3 || narration.length > 1000) throw new Error("Enter a narration of 3–1000 characters.");
  const amount = input.amountPaise;
  const tax = input.taxPaise ?? 0;
  if (!Number.isSafeInteger(amount) || Number(amount) < 1 || Number(amount) > 9_000_000_000_000
      || !Number.isSafeInteger(tax) || Number(tax) < 0 || Number(tax) > Number(amount))
    throw new Error("Enter valid positive amount and tax values in paise.");
  if (input.kind !== "contra" && !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(String(input.partyId ?? "")))
    throw new Error("Choose a supplier or customer.");
  for (const [key,limit] of [["reference",120],["paymentMethod",80],["costCentre",80]] as const)
    if (input[key] != null && (typeof input[key] !== "string" || (input[key] as string).length > limit))
      throw new Error(`Enter a valid ${key}.`);
  return { kind: input.kind, documentDate: date, dueDate, partyId: input.kind === "contra" ? null : String(input.partyId),
    narration, amountPaise: Number(amount), taxPaise: Number(tax), reference: String(input.reference ?? "").trim(),
    paymentMethod: input.paymentMethod ? String(input.paymentMethod).trim() : null,
    costCentre: input.costCentre ? String(input.costCentre).trim() : null };
}

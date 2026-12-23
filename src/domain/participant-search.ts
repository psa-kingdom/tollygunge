import type { RosterRow } from "./event-roster";

/** Quoted phrases and field:value terms, combined with AND, like mail search. */
export function participantMatches(row: RosterRow, query: string, payment: string) {
  const fields: Record<string, string> = {
    name: row.name, email: row.email, number: row.number, phone: row.phone,
    organisation: row.organisation, membership: row.plan, payment,
    status: row.registrationStatus, attendance: row.attendance,
  };
  const all = Object.values(fields).join(" ").toLowerCase();
  return (query.match(/(?:[^\s"]+|"[^"]*")+/g) ?? []).every(term => {
    const negative = term.startsWith("-");
    const value = negative ? term.slice(1) : term;
    const colon = value.indexOf(":");
    const field = colon > 0 ? value.slice(0, colon).toLowerCase() : "";
    const text = (field in fields ? value.slice(colon + 1) : value).replaceAll('"', "").toLowerCase();
    const haystack = field in fields ? fields[field].toLowerCase() : all;
    const matches = ["payment", "status", "attendance", "membership"].includes(field)
      ? haystack === text : haystack.includes(text);
    return negative ? !matches : matches;
  });
}

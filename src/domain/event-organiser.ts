/** Storage/payment keys remain stable; names are presentation, not payment identities. */
export const organiserNames = {
  TPA: "Tollygunge Professional Association",
  "CA CP Study Circle": "Tollygunge CA CPE Study Circle of EIRC of ICAI",
} as const;
export function eventOrganiserName(value: string | null | undefined) {
  return value && value in organiserNames ? organiserNames[value as keyof typeof organiserNames] : value || "Organiser not recorded";
}

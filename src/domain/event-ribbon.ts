import { record } from "./operations";
export function ribbonSettings(value: unknown) {
  const input = record(value);
  if (typeof input.enabled !== "boolean" || !Number.isInteger(input.priority) || Number(input.priority)<0 || Number(input.priority)>1000) throw Error("Choose ribbon visibility and a priority from 0 to 1000.");
  function instant(value: unknown) {
    if (value === null || value === "" || value === undefined) return null;
    const parts = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.exec(value) : null;
    if (!parts) throw Error("Choose valid ribbon dates in IST.");
    const [, year, month, day, hour, minute, second, zone] = parts;
    const calendar = new Date(Date.UTC(+year, +month - 1, +day));
    if (calendar.getUTCFullYear() !== +year || calendar.getUTCMonth() !== +month - 1 || calendar.getUTCDate() !== +day || +hour > 23 || +minute > 59 || +second > 59 || (zone !== "Z" && (+zone.slice(1, 3) > 23 || +zone.slice(4) > 59)) || !Number.isFinite(Date.parse(value as string))) throw Error("Choose valid ribbon dates in IST.");
    return new Date(value as string).toISOString();
  }
  const startsAt=instant(input.startsAt),endsAt=instant(input.endsAt);
  if(startsAt&&endsAt&&endsAt<=startsAt)throw Error("Ribbon end must follow its start.");
  return {enabled:input.enabled,priority:Number(input.priority),startsAt,endsAt};
}

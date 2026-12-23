export function pastEventStart(startsAt: string | Date, now = Date.now()) {
  return new Date(startsAt).getTime() <= now;
}
export const pastEventNotice = "Past event date: this event can be published for your history. Registration and automatic reminders will stay closed.";

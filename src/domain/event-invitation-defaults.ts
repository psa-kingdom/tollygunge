/** Client-safe text defaults; server invitation rendering stays in event-invitations. */
export const invitationDefaults = {
  subject: "Your personal invitation · {eventTitle}",
  body: "Dear {name},\n\nWe would be delighted to welcome you to {eventTitle}, organised by {organiser}.\n\n{when}\nVenue: {venue}\n\n{registrationNote}\nView the event: {eventUrl}\n\nWe look forward to your participation.",
};

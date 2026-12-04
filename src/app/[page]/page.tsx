import { membershipPlans } from "@/lib/membership-plans";
import { validEventDate, eventInDateRange } from "@/domain/event-date-range";
import { selectPublicEvents } from "@/domain/public-event-selection";
import { publicHistoricalEvents } from "@/lib/public-historical-events";
import { peopleFallback } from "@/domain/people-placement";
import { publishedPeople } from "@/lib/public-people";
import { PublicContentView } from "@/components/public-content-view";
import { notFound } from "next/navigation";
import { SiteShell } from "@/components/site-shell";
import { publishedPage, publishedArticles, publishedGalleryMedia } from "@/lib/public-content";
import { getDatabase } from "@/lib/database";
import {publishedSettings,publishedResources} from '@/lib/website-content';
import { type PublicGovernanceEntry } from "@/components/public-governance";
export const dynamic = "force-dynamic";
import { sitePages as pages } from "@/domain/site-pages";
import { publicMetadata } from "@/domain/public-metadata";
export function generateStaticParams() {
  return Object.keys(pages).map((page) => ({ page }));
}
export async function generateMetadata({
  params,
}: {
  params: Promise<{ page: string }>;
}) {
  const { page } = await params;
  if (!pages[page]) return { title: "Page not found", robots: { index: false, follow: false } };
  const content = await publishedPage(page);
  return publicMetadata(`/${page}`, page === "events" ? "Events" : content?.title ?? pages[page].title, content?.intro || pages[page].intro);
}
export default async function ContentPage({
  params, searchParams,
}: {
  params: Promise<{ page: string }>;
  searchParams: Promise<{ month?: string; from?: string; to?: string; past?: string; organiser?: string }>;
}) {
  const { page } = await params;
  const query = await searchParams;
  const organiser = query.organiser === "study-circle" ? "study-circle" : "tpa";
  const eventFilters = new URLSearchParams();
  for (const key of ["month", "from", "to", "past"] as const) {
    if (typeof query[key] === "string") eventFilters.set(key, query[key]);
  }
  const requestedMonth = query.month;
  const from = validEventDate(query.from), to = validEventDate(query.to);
  const month = typeof requestedMonth === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : "";
  const fallback = pages[page];
  if (!fallback) notFound();
  const live = await publishedPage(page);
  const data = live
    ? { ...fallback, ...live }
    : {
        ...fallback,
        sourceUrl: "",
        attribution: "",
        sections: fallback.sections.map((section) => ({ ...section })),
      };
  const articles = page === "resources" ? await publishedArticles(4) : [];
  const people: PublicGovernanceEntry[] =
    ["about", "governance"].includes(page) && process.env.DATABASE_URL
      ? await publishedPeople()
      : [];
  if (!live) Object.assign(data, peopleFallback(page, data, people));
  const media = page === "resources" ? await publishedGalleryMedia(4) : [];
  const allEvents =
    page === "events" && process.env.DATABASE_URL
      ? (
          await getDatabase().query(
            "SELECT id,title,description,location,organiser,starts_at,ends_at,(ends_at>now()) AS upcoming,speakers,EXISTS(SELECT 1 FROM tpa.event_banners b WHERE b.event_id=events.id) AS has_banner,(SELECT a.id FROM tpa.event_assets a WHERE a.event_id=events.id AND a.type='photos' AND a.status='published' AND a.eligibility='public' AND a.content_type IN ('image/jpeg','image/png') ORDER BY a.uploaded_at DESC,a.id LIMIT 1) AS photo_asset_id FROM tpa.events WHERE status='published' AND visibility='public' AND deleted_at IS NULL AND ($1::text='' OR to_char(starts_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM')=$1) ORDER BY starts_at DESC", [month],
          )
        ).rows
      : [];
  const allPast = page === "events" && query.past === "all";
  const inRange = (date: string) => eventInDateRange(date, from, to);
  const matchingEvents = allEvents.filter(event =>
    (event.organiser === "CA CP Study Circle") === (organiser === "study-circle") &&
    inRange(new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(event.starts_at))),
  );
  const history = page === "events" && organiser === "tpa" ? await publicHistoricalEvents(month) : [];
  const past = selectPublicEvents(matchingEvents.filter(event => !event.upcoming), history.filter(event => inRange(event.date)), month, allPast || from || to ? null : 3);
  const events = [...matchingEvents.filter(event => event.upcoming), ...past.events];
  const pastEvents = past.historical;
  if (!live && page === "resources" && articles.length)
    data.sections[0].text =
      "Editorially reviewed association insights and attributed professional updates.";
  if (!live && page === "resources" && media.length)
    data.sections[1].text =
      "Editorially reviewed association images. Private application documents are excluded.";
  return (
    <SiteShell>
      <PublicContentView
        page={page}
        data={data}
        context={{ membershipPlans: page === "membership" ? await membershipPlans() : undefined, people, media, events, pastEvents, allPast, organiser, eventFilters: eventFilters.toString(), articles,biographyTemplate:(await publishedSettings('shared')).biographyHeading,importantLinks:page==='resources'?await publishedResources('link'):[],downloads:page==='resources'?await publishedResources('document'):[] }}
      />
    </SiteShell>
  );
}

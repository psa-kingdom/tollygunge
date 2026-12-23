import { planTotal, defaultMembershipPlans, type MembershipPlanDetails } from "@/domain/membership-plans";
import { showMemberSection, orderedProfileGroups } from "@/domain/people-placement";
import type { PublicHistoricalEvent } from "@/lib/public-historical-events";
import Link from "next/link";
import Image from "next/image";
import { PublicInquiry } from "./public-inquiry";
import { PublicBreadcrumbs } from "./public-breadcrumbs";
import {
  PublicGovernance,
  type PublicGovernanceEntry,
} from "./public-governance";
import { RichContent } from "./rich-content";
import type { ContentBody } from "@/domain/operations";
import { ResourceArticleCards, ResourceMediaGallery, type ResourceArticle, type ResourceImage } from "./resource-collections";
export type PublicContentContext = {
  membershipPlans?: MembershipPlanDetails[];
  pastEvents?: PublicHistoricalEvent[];
  allPast?: boolean;
  organiser?: "tpa" | "study-circle";
  eventFilters?: string;
  defaultPage?: ContentBody;
  biographyTemplate?: string;
  importantLinks?: {
    id: string;
    published: { title: string; url: string; description: string };
  }[];
  downloads?: {
    id: string;
    published: {
      title: string;
      url: string;
      description: string;
      fileId: string | null;
    };
  }[];
  people: PublicGovernanceEntry[];
  media: ResourceImage[];
  events: {
    has_banner?: boolean;
    photo_asset_id?: string;
    id: string;
    title: string;
    upcoming: boolean;
    speakers?: { name: string }[];
    starts_at: string;
    location: string;
  }[];
  articles: ResourceArticle[];
};
export const emptyContentContext: PublicContentContext = {
  people: [],
  media: [],
  events: [],
  articles: [],
};
export function PublicContentView({
  page,
  data,
  context = emptyContentContext,
  readOnly = false,
}: {
  page: string;
  data: ContentBody & { label?: string };
  context?: PublicContentContext;
  readOnly?: boolean;
}) {
  const { people, media, events, articles } = context;
  const visibleSections = data.sections
    .map((section, i) => ({ section, i }))
    .filter(({ i }) => {
      if (page === "events" && !readOnly && i === 0) {
        return events.some(event => event.upcoming) ||
          !(events.length || context.pastEvents?.length);
      }
      if (!readOnly && page === "resources" && i === 2 && !context.downloads?.length) return false;
      return showMemberSection(page, i, people);
    });
  const contactPhoto = page === "contact" && !data.heroMediaId;
  const illustration =
    page === "membership" || page === "about"
      ? "/design/book-community-watercolor.webp"
      : page === "resources"
        ? "/design/book-knowledge-watercolor.webp"
        : undefined;
  const historicalCovers: Record<string, string> = {
    "2026-08-14": "/design/events/2026-08-14-tax-audit.png",
    "2026-09-02": "/design/events/2026-09-02-auditing.png",
    "2026-10-03": "/design/events/2026-10-03-annual-filings.png",
  };
  const cardsArchiveLink = () => {
    const filters = new URLSearchParams(context.eventFilters);
    filters.set("organiser", context.organiser ?? "tpa");
    if (context.allPast) filters.delete("past");
    else filters.set("past", "all");
    return <Link className="button secondary public-event-archive-toggle" href={`/events?${filters}#section-1`}>
      {context.allPast ? "Show recent events" : "View all past events"}
    </Link>;
  };
  type SectionBlock = (typeof visibleSections)[number] & { profileEntries?: PublicGovernanceEntry[]; profileTitle?: string; blockKey?: string; showCopy?: boolean };
  let orderedSections: SectionBlock[] = visibleSections;
  if (!readOnly && ["about", "governance"].includes(page)) {
    const groups = orderedProfileGroups(page, people).filter(group => visibleSections.some(item => item.i === group.section));
    const profileSections = new Set(groups.map(group => group.section));
    const copied = new Set<number>();
    const blocks: SectionBlock[] = groups.map(group => {
      const showCopy = !copied.has(group.section);
      copied.add(group.section);
      return { section: data.sections[group.section], i: group.section, profileEntries: group.entries, profileTitle: group.title, blockKey: showCopy ? undefined : group.key, showCopy };
    });
    let inserted = false;
    orderedSections = visibleSections.flatMap(item => {
      if (!profileSections.has(item.i)) return [item];
      if (inserted) return [];
      inserted = true;
      return blocks;
    });
  }
  const renderSection = ({ section, i, profileEntries, profileTitle, blockKey, showCopy = true }: SectionBlock) => (
    <section
      id={`section-${blockKey ?? i}`}
      className="content-section"
      aria-labelledby={`section-heading-${blockKey ?? i}`}
      key={blockKey ?? i}
    >
      <h2
        hidden={!profileEntries && !readOnly && ["about", "governance"].includes(page) && people.some(p => p.published.page === page && p.published.section === i)}
        data-cms-field={readOnly ? `sections.${i}.title` : undefined}
        id={`section-heading-${blockKey ?? i}`}
        className={
          section.titleSize
            ? `content-title-${section.titleSize}`
            : undefined
        }
      >
        {profileTitle ?? (page === "resources" && i === 1 && !readOnly ? "Gallery" : section.title)}
      </h2>
      <div className="public-section-body">
        {showCopy && section.mediaId && (
          <Image
            unoptimized
            src={`/media/${section.mediaId}`}
            alt={section.mediaAlt || ""}
            width={1000}
            height={600}
            style={{
              width: "100%",
              height: "auto",
              borderRadius: 12,
              marginBottom: 24,
            }}
          />
        )}
        <div
          data-cms-field={readOnly ? `sections.${i}.text` : undefined}
        >
          {showCopy && (page !== "events" || i >= 2 || readOnly) &&
            <RichContent document={section.rich} text={section.text} />}
          {page === "contact" && i === 1 && !section.mediaId && (
            <Image className="contact-office-photo" src="/design/contact-collaboration.webp"
              width={800} height={500} sizes="(max-width: 767px) 100vw, 40vw" alt="" />
          )}
        </div>
        {["about", "governance"].includes(page) && (
          <PublicGovernance
            grouped={!readOnly && !profileEntries}
            compact={page === "governance"}
            biographyTemplate={context.biographyTemplate}
            entries={profileEntries ?? people.filter(
              (person) =>
                person.published.page === page &&
                person.published.section === i,
            )}
          />
        )}
        {page === "resources" && i === 1 && media.length > 0 && (
          <>
            <ResourceMediaGallery media={media.slice(0, 4)} preview={readOnly} />
            {!readOnly && <Link className="button secondary resource-view-all" href="/media">View all gallery photos</Link>}
          </>
        )}
        {page === "resources" && i === 2 && (
          <div className="resource-row">
            {context.downloads?.map((resource) => (
              <article key={resource.id}>
                <h3>
                  <a
                    href={
                      resource.published.fileId
                        ? `/downloads/${resource.id}`
                        : resource.published.url
                    }
                  >
                    {resource.published.title}
                  </a>
                </h3>
                <p>{resource.published.description}</p>
              </article>
            ))}
          </div>
        )}
        {page === "events" && i < 2 && (() => {
          const cards = events.filter(event => event.upcoming === (i === 0))
            .map(event => ({
              title: event.title,
              href: `/events/${event.id}`,
              date: new Date(event.starts_at),
              location: event.location,
              speakers: event.speakers?.map(speaker => speaker.name).filter(Boolean).join(", "),
              image: event.has_banner
                ? `/api/event-banners/${event.id}`
                : i === 0 && process.env.NODE_ENV === "development" && event.title.startsWith("[Demo] ")
                  ? "/design/contact-discussion.webp"
                  : event.photo_asset_id ? `/api/event-assets/${event.photo_asset_id}?view=photo` : undefined,
            }));
          if (i === 1) {
            for (const event of context.pastEvents ?? []) {
              cards.push({
                title: event.title,
                href: `/events/history/${event.date}`,
                date: new Date(`${event.date}T12:00:00+05:30`),
                location: event.location,
                speakers: event.speakers.split(/[;\n]+/).map(name => name.trim()).filter(Boolean).join(", "),
                image: historicalCovers[event.date] ?? (event.photoAssetId ? `/api/event-assets/${event.photoAssetId}?view=photo` : undefined),
              });
            }
          }
          cards.sort((a, b) =>
            (a.date.getTime() - b.date.getTime()) * (i === 0 ? 1 : -1));
          if (!cards.length) return <p>{i === 0 ? "No upcoming events." : "No past events."}</p>;
          return (
            <div className={i === 0 ? "public-event-grid public-event-upcoming" : "public-event-grid"}>
              {cards.map(card => (
                <article key={card.href} className={i === 1 ? "public-event-detail-card public-past-event-card" : "public-event-detail-card"}>
                  <div className="public-event-card-copy">
                    <time dateTime={card.date.toISOString()}>
                      {card.date.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" })}
                    </time>
                    <h3><Link href={card.href}>{card.title}</Link></h3>
                    {card.location && <p>{card.location}</p>}
                    {card.speakers && <p>{card.speakers.includes(", ") ? "Speakers" : "Speaker"}: {card.speakers}</p>}
                  </div>
                  {card.image && (
                    <Image className="public-event-card-image" src={card.image} alt=""
                      width={480} height={240} sizes="(max-width: 600px) 100vw, 35vw"
                      unoptimized={card.image.startsWith("/api/")} />
                  )}
                </article>
              ))}
            </div>
          );
        })()}
        {page === "events" && i === 1 && !readOnly && cardsArchiveLink()}
        {page === "resources" && i === 0 && articles.length > 0 && (
          <>
            <ResourceArticleCards articles={articles.slice(0, 4)} />
            {!readOnly && <Link className="button secondary resource-view-all" href="/blogs">View all blogs</Link>}
          </>
        )}
        {page === "contact" && i === 3 && (
          <fieldset
            disabled={readOnly}
            className="public-inquiry-container"
          >
            <PublicInquiry source="contact" />
          </fieldset>
        )}
        {page === "membership" && i === 1 && (
          <>
            <div className="plan-grid">
              {(context.membershipPlans ?? defaultMembershipPlans).map((plan) => (
                <article className="plan-card" key={plan.code}>
                  <span className="eyebrow">TPA MEMBERSHIP</span>
                  <h3>{plan.name}</h3>
                  <p>{plan.cost_configured ? new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(planTotal(plan) / 100) : "Cost awaiting publication"}</p>
                  {plan.benefits && <p className="prose-text">{plan.benefits}</p>}
                  {plan.code === "Free" && (
                    <Link className="text-link" href="/signup">Join TPA </Link>
                  )}
                </article>
              ))}
            </div>
            <div className="application-path">
              <span className="page-index-label">
                Your application journey
              </span>
              <ol>
                {[
                  "Choose a plan",
                  "Add your details",
                  "Upload documents",
                  "Payment",
                  "Association review",
                  "Approval & membership number",
                ].map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
          </>
        )}
        {page === "resources" && i === 3 && (
          <ul className="resource-link-chips">
            {(context.importantLinks ?? []).map(({ id, published: link }) => (
              <li key={id}>
                <a className="resource-link-chip" href={link.url}
                  target="_blank" rel="noopener noreferrer"
                  title={link.description || undefined}>
                  {link.title}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );

  return (
    <main id="main" className={`public-information public-page-${page}`}>
      <div className="page-heading">
        <div className="page-heading-copy">
          <span
            className="eyebrow"
            data-cms-field={readOnly ? "label" : undefined}
          >
            {data.label}
          </span>
          <h1
            data-cms-field={readOnly ? "title" : undefined}
            className={
              data.titleSize ? `content-title-${data.titleSize}` : undefined
            }
          >
            {page === "events" && !readOnly ? "Events" : data.title}
          </h1>
          <div data-cms-field={readOnly ? "intro" : undefined}>
            <RichContent document={data.introRich} text={data.intro} />
          </div>
          {page === "membership" && (
            <Link className="button page-primary-action" href="/join">
              Start your application
            </Link>
          )}
          {page === "contact" && (
            <a className="button page-primary-action" href="#section-3">
              Send an inquiry
            </a>
          )}
        </div>
        {(data.heroMediaId || illustration || contactPhoto) && (
          <Image
            className="page-heading-art"
            data-cms-field={readOnly ? "heroMediaId" : undefined}
            src={
              data.heroMediaId ? `/media/${data.heroMediaId}` : contactPhoto ? "/design/contact-discussion.webp" : illustration!
            }
            width={contactPhoto ? 1440 : 480}
            height={contactPhoto ? 900 : 480}
            sizes={contactPhoto ? "(max-width: 767px) 100vw, 50vw" : "(max-width: 767px) 260px, 390px"}
            alt={data.heroMediaId ? data.heroAlt || "" : ""}
            aria-hidden={!data.heroMediaId || undefined}
            unoptimized={Boolean(data.heroMediaId)}
          />
        )}
      </div>
      {page === "events" && !readOnly && (
        <nav className="public-event-organisers" aria-label="Event organiser">
          {(["tpa", "study-circle"] as const).map((option) => {
            const query = new URLSearchParams(context.eventFilters);
            query.set("organiser", option);
            return (
              <Link key={option} href={`/events?${query}`}
                aria-current={(context.organiser ?? "tpa") === option ? "page" : undefined}>
                {option === "tpa" ? "TPA" : "Study Circle"}
              </Link>
            );
          })}
        </nav>
      )}
      <div className="public-content-layout">
        <div className="content-page">
          {page === "contact" ? (
            <>
              {visibleSections.filter(({ i }) => i === 3).map(renderSection)}
              <div className="public-contact-details">
                {visibleSections.filter(({ i }) => i !== 3).map(renderSection)}
              </div>
            </>
          ) : orderedSections.map(renderSection)}
        </div>
      </div>
    </main>
  );
}
export function ArticleContentView({
  body,
  breadcrumbs = false,
}: {
  body: ContentBody;
  breadcrumbs?: boolean;
}) {
  return (
    <main id="main" className="page-content">
      {breadcrumbs && (
        <PublicBreadcrumbs
          section="Media"
          href="/resources"
          title={body.title}
        />
      )}
      <span className="eyebrow">TPA INSIGHTS</span>
      <h1
        className={
          body.titleSize ? `content-title-${body.titleSize}` : undefined
        }
      >
        {body.title}
      </h1>
      <RichContent document={body.introRich} text={body.intro} />
      {body.heroMediaId && (
        <Image className="article-cover" unoptimized src={`/media/${body.heroMediaId}`}
          width={1200} height={675} alt={body.heroAlt || ""} />
      )}
      {body.sections.map((s, i) => (
        <section id={`section-${i}`} className="content-section" key={i}>
          <h2
            className={s.titleSize ? `content-title-${s.titleSize}` : undefined}
          >
            {s.title}
          </h2>
          <RichContent document={s.rich} text={s.text} />
        </section>
      ))}
      {body.sourceUrl && (
        <p>
          {body.attribution} ·{" "}
          <a href={body.sourceUrl} rel="noopener noreferrer">
            Original source
          </a>
        </p>
      )}
    </main>
  );
}

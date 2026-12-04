import { PublicEventPhotos, publicEventPhotos } from "@/components/public-event-resources";
import { SiteShell } from "@/components/site-shell";
import { ResourceArchive, ResourceMediaGallery } from "@/components/resource-collections";
import { publicMetadata } from "@/domain/public-metadata";
import { publishedGalleryMedia } from "@/lib/public-content";

export const dynamic = "force-dynamic";
export const metadata = publicMetadata("/media", "Media", "Published media from Tollygunge Professional Association.");

export default async function MediaPage() {
  const [media, photos] = await Promise.all([publishedGalleryMedia(), publicEventPhotos()]);
  return (
    <SiteShell>
      <ResourceArchive title="Media">
        <PublicEventPhotos photos={photos} />
        {media.length > 0 && <ResourceMediaGallery media={media} />}
        {!media.length && !photos.length && <p>No media has been published yet.</p>}
      </ResourceArchive>
    </SiteShell>
  );
}

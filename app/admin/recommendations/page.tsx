import type { Metadata } from "next";
import { getAuthenticatedAdminViewer } from "@/lib/auth";
import { isFullAdmin } from "@/lib/adminRole";
import { db } from "@/lib/db";
import { isValidArea, isValidCategory, type RecommendationItem } from "@/lib/recommendations";
import ReadOnlyBanner from "@/app/admin/components/ReadOnlyBanner";
import RecommendationsAdmin from "./RecommendationsAdmin";

export const metadata: Metadata = {
  title: "Recommendations Editor | Arya & Christa",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function RecommendationsAdminPage() {
  const adminFamily = await getAuthenticatedAdminViewer();
  const canEdit = isFullAdmin(adminFamily.adminRole);

  const rows = await db.recommendation.findMany({
    orderBy: [{ isFeatured: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
  });

  const recommendations: RecommendationItem[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: isValidCategory(r.category) ? r.category : "dining",
    area: isValidArea(r.area) ? r.area : "csl",
    neighborhood: r.neighborhood,
    note: r.note,
    tags: r.tags,
    lat: r.lat,
    lng: r.lng,
    googleMapsUrl: r.googleMapsUrl,
    isFeatured: r.isFeatured,
    isPublished: r.isPublished,
    sortOrder: r.sortOrder,
  }));

  return (
    <>
      {!canEdit && (
        <div className="max-w-6xl mx-auto px-4 pt-4">
          <ReadOnlyBanner />
        </div>
      )}
      <RecommendationsAdmin initialItems={recommendations} canEdit={canEdit} />
    </>
  );
}

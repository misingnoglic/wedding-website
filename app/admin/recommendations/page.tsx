import type { Metadata } from "next";
import { getAuthenticatedAdmin } from "@/lib/auth";
import { db } from "@/lib/db";
import { isValidArea, isValidCategory, type RecommendationItem } from "@/lib/recommendations";
import RecommendationsAdmin from "./RecommendationsAdmin";

export const metadata: Metadata = {
  title: "Recommendations Editor | Arya & Christa",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function RecommendationsAdminPage() {
  await getAuthenticatedAdmin();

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

  return <RecommendationsAdmin initialItems={recommendations} />;
}

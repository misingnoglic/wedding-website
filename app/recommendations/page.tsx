import type { Metadata } from "next";
import { db } from "@/lib/db";
import { isValidArea, isValidCategory, type RecommendationItem } from "@/lib/recommendations";
import RecommendationsClient from "./RecommendationsClient";

export const metadata: Metadata = {
  title: "Cabo Recommendations | Arya & Christa",
  description:
    "Our favorite restaurants, tacos, rooftops, beach clubs, and essentials in Cabo San Lucas and San José del Cabo.",
};

export const dynamic = "force-dynamic";

export default async function RecommendationsPage() {
  const rows = await db.recommendation.findMany({
    where: { isPublished: true },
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

  return <RecommendationsClient recommendations={recommendations} />;
}

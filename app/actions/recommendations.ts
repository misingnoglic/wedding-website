"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getAuthenticatedAdmin } from "@/lib/auth";
import { logAuditEvent } from "@/lib/audit";
import {
  inferAreaFromCoords,
  inferNeighborhoodFromCoords,
  isValidArea,
  isValidCategory,
  parseGoogleMapsPlaceUrl,
  type PlaceAreaId,
} from "@/lib/recommendations";

export interface RecommendationInput {
  id?: string;
  name: string;
  category: string;
  area: string;
  neighborhood: string;
  note: string | null;
  tags: string[];
  lat: number;
  lng: number;
  googleMapsUrl: string;
  isFeatured: boolean;
  isPublished: boolean;
  sortOrder: number;
}

export interface ResolvedMapsLink {
  name: string | null;
  lat: number | null;
  lng: number | null;
  area: PlaceAreaId | null;
  neighborhood: string | null;
  googleMapsUrl: string;
  error?: string;
}

function refresh() {
  revalidatePath("/recommendations");
  revalidatePath("/admin/recommendations");
}

function cleanText(s: string | null | undefined): string | null {
  return s && s.trim() ? s.trim() : null;
}

export async function resolveMapsLinkAction(rawUrl: string): Promise<ResolvedMapsLink> {
  await getAuthenticatedAdmin();

  const trimmed = rawUrl.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    return {
      name: null,
      lat: null,
      lng: null,
      area: null,
      neighborhood: null,
      googleMapsUrl: trimmed,
      error: "Please paste a full Google Maps URL starting with https://",
    };
  }

  let targetUrl = trimmed;
  try {
    const parsedHost = new URL(trimmed).hostname.toLowerCase();
    const isShortener =
      parsedHost === "maps.app.goo.gl" ||
      parsedHost === "goo.gl" ||
      parsedHost === "g.co";

    if (isShortener) {
      const res = await fetch(trimmed, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(8000),
      });
      const loc = res.headers.get("location");
      if (loc) {
        targetUrl = loc;
      }
    }
  } catch (err) {
    console.error("Google Maps resolve error:", err);
    return {
      name: null,
      lat: null,
      lng: null,
      area: null,
      neighborhood: null,
      googleMapsUrl: trimmed,
      error: "Could not reach Google Maps to resolve that short link. Try pasting the full browser URL.",
    };
  }

  const parsed = parseGoogleMapsPlaceUrl(targetUrl);
  if (parsed.lat === null || parsed.lng === null) {
    return {
      name: parsed.name,
      lat: null,
      lng: null,
      area: null,
      neighborhood: null,
      googleMapsUrl: trimmed,
      error: "Found the link, but couldn't extract coordinates. Make sure it's a specific Google Maps place pin.",
    };
  }

  return {
    name: parsed.name,
    lat: parsed.lat,
    lng: parsed.lng,
    area: inferAreaFromCoords(parsed.lat, parsed.lng),
    neighborhood: inferNeighborhoodFromCoords(parsed.lat, parsed.lng),
    googleMapsUrl: trimmed,
  };
}

export async function saveRecommendation(
  input: RecommendationInput
): Promise<{ id?: string; error?: string }> {
  const admin = await getAuthenticatedAdmin();

  const name = input.name.trim();
  if (!name) return { error: "Please give this place a name." };
  if (!isValidCategory(input.category)) return { error: "Please pick a valid category." };
  if (!isValidArea(input.area)) return { error: "Please pick a valid area." };

  const lat = Number(input.lat);
  const lng = Number(input.lng);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { error: "Latitude and longitude must be valid numbers." };
  }

  const googleMapsUrl = input.googleMapsUrl.trim();
  if (!/^https?:\/\//i.test(googleMapsUrl)) {
    return { error: "Google Maps link must start with https://" };
  }

  const tags = Array.from(
    new Set(
      (input.tags ?? [])
        .map((t) => t.trim())
        .filter(Boolean)
    )
  ).slice(0, 8);

  const data = {
    name,
    category: input.category,
    area: input.area,
    neighborhood: input.neighborhood.trim(),
    note: cleanText(input.note),
    tags,
    lat,
    lng,
    googleMapsUrl,
    isFeatured: Boolean(input.isFeatured),
    isPublished: Boolean(input.isPublished),
    sortOrder: Math.round(Number(input.sortOrder) || 0),
  };

  try {
    const saved = input.id
      ? await db.recommendation.update({ where: { id: input.id }, data })
      : await db.recommendation.create({ data });

    await logAuditEvent({
      actorType: "ADMIN",
      actorName: `${admin.name} (Admin)`,
      eventType: "RECOMMENDATION_UPDATED",
      description: `${input.id ? "Updated" : "Added"} recommendation "${name}".`,
    });

    refresh();
    return { id: saved.id };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === "P2002") {
      return { error: "A recommendation with that Google Maps URL already exists." };
    }
    console.error("Save recommendation error:", err);
    return { error: "Could not save recommendation. Please try again." };
  }
}

export async function toggleRecommendationPublished(
  id: string,
  isPublished: boolean
): Promise<{ error?: string }> {
  const admin = await getAuthenticatedAdmin();
  try {
    const updated = await db.recommendation.update({
      where: { id },
      data: { isPublished },
      select: { name: true },
    });
    await logAuditEvent({
      actorType: "ADMIN",
      actorName: `${admin.name} (Admin)`,
      eventType: "RECOMMENDATION_UPDATED",
      description: `${isPublished ? "Published" : "Hidden"} recommendation "${updated.name}".`,
    });
    refresh();
    return {};
  } catch (err) {
    console.error("Toggle recommendation error:", err);
    return { error: "Could not update visibility." };
  }
}

export async function deleteRecommendation(id: string): Promise<{ error?: string }> {
  const admin = await getAuthenticatedAdmin();
  try {
    const deleted = await db.recommendation.delete({
      where: { id },
      select: { name: true },
    });
    await logAuditEvent({
      actorType: "ADMIN",
      actorName: `${admin.name} (Admin)`,
      eventType: "RECOMMENDATION_UPDATED",
      description: `Deleted recommendation "${deleted.name}".`,
    });
    refresh();
    return {};
  } catch (err) {
    console.error("Delete recommendation error:", err);
    return { error: "Could not delete recommendation." };
  }
}

export type CategoryId =
  | "dining"
  | "tacos"
  | "drinks"
  | "beach"
  | "coffee"
  | "explore"
  | "essentials";

export type AreaId = "all" | "csl" | "sjd";
export type PlaceAreaId = "csl" | "sjd";

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  shortLabel: string;
  glyph: string;
  color: string;
  bgClass: string;
  textClass: string;
}

export const CATEGORIES: Record<CategoryId, CategoryMeta> = {
  dining: {
    id: "dining",
    label: "Dining",
    shortLabel: "Dining",
    glyph: "🍽",
    color: "#27272A",
    bgClass: "bg-zinc-900/10",
    textClass: "text-zinc-800",
  },
  tacos: {
    id: "tacos",
    label: "Tacos & Casual",
    shortLabel: "Tacos",
    glyph: "🌮",
    color: "#B46A3C",
    bgClass: "bg-amber-800/10",
    textClass: "text-amber-900",
  },
  drinks: {
    id: "drinks",
    label: "Drinks & Rooftops",
    shortLabel: "Drinks",
    glyph: "🍸",
    color: "#7C6A8A",
    bgClass: "bg-purple-900/10",
    textClass: "text-purple-900",
  },
  beach: {
    id: "beach",
    label: "Beaches and Beach Clubs",
    shortLabel: "Beach",
    glyph: "🏖",
    color: "#4F818C",
    bgClass: "bg-cyan-900/10",
    textClass: "text-cyan-900",
  },
  coffee: {
    id: "coffee",
    label: "Coffee & Sweets",
    shortLabel: "Coffee",
    glyph: "☕",
    color: "#8C6239",
    bgClass: "bg-orange-900/10",
    textClass: "text-orange-950",
  },
  explore: {
    id: "explore",
    label: "Explore & Art",
    shortLabel: "Explore",
    glyph: "🎨",
    color: "#6B7D54",
    bgClass: "bg-sage/20",
    textClass: "text-zinc-800",
  },
  essentials: {
    id: "essentials",
    label: "Essentials",
    shortLabel: "Essentials",
    glyph: "🛒",
    color: "#52525B",
    bgClass: "bg-zinc-200/80",
    textClass: "text-zinc-700",
  },
};

export const CATEGORY_ORDER: CategoryId[] = [
  "dining",
  "tacos",
  "drinks",
  "beach",
  "coffee",
  "explore",
  "essentials",
];

export const AREAS: { id: AreaId; label: string; subtitle: string }[] = [
  { id: "all", label: "All Cabo", subtitle: "Cabo San Lucas & San José del Cabo" },
  { id: "csl", label: "Cabo San Lucas", subtitle: "~5–15 min from The Cape" },
  { id: "sjd", label: "San José del Cabo", subtitle: "~30–35 min east" },
];

export const THE_CAPE = {
  name: "The Cape, a Thompson Hotel",
  subtitle: "Wedding Venue & Host Hotel",
  lat: 22.8986,
  lng: -109.8705,
  googleMapsUrl: "https://maps.app.goo.gl/3s2qW9Q9c6pK2V4v6",
};

export interface RecommendationItem {
  id: string;
  name: string;
  category: CategoryId;
  area: PlaceAreaId;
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

export function isValidCategory(value: string): value is CategoryId {
  return (CATEGORY_ORDER as string[]).includes(value);
}

export function isValidArea(value: string): value is PlaceAreaId {
  return value === "csl" || value === "sjd";
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateDriveFromCape(lat: number, lng: number): string {
  const km = distanceKm(THE_CAPE.lat, THE_CAPE.lng, lat, lng);
  if (km < 0.2) return "At The Cape";
  if (km < 2.2) return "~5 min from The Cape";
  if (km < 6) return "~10–12 min from The Cape";
  if (km < 12) return "~15 min from The Cape";
  return "~30–35 min from The Cape";
}

export function inferAreaFromCoords(lat: number, lng: number): PlaceAreaId {
  const distToCsl = distanceKm(lat, lng, 22.89, -109.90);
  const distToSjd = distanceKm(lat, lng, 23.06, -109.70);
  return distToSjd < distToCsl ? "sjd" : "csl";
}

export function inferNeighborhoodFromCoords(lat: number, lng: number): string {
  const distCape = distanceKm(lat, lng, THE_CAPE.lat, THE_CAPE.lng);
  if (distCape < 0.2) return "At The Cape Hotel";
  if (distCape < 2.2) return "Misiones del Cabo · Near The Cape";

  const area = inferAreaFromCoords(lat, lng);
  if (area === "sjd") {
    if (distanceKm(lat, lng, 23.0628, -109.6968) < 0.6) {
      return "Gallery District · San José del Cabo";
    }
    if (distanceKm(lat, lng, 23.044, -109.701) < 1.2) {
      return "Hotel Zone · San José del Cabo";
    }
    return "San José del Cabo";
  }

  if (distanceKm(lat, lng, 22.888, -109.905) < 0.6) {
    return "Médano Beach";
  }
  return "Downtown Cabo San Lucas";
}

export type MapPlatform = "ios" | "android" | "desktop";

export function detectMapPlatform(): MapPlatform {
  if (typeof navigator === "undefined") return "desktop";
  const ua = navigator.userAgent || "";
  if (
    /iPad|iPhone|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  ) {
    return "ios";
  }
  if (/Android/i.test(ua)) {
    return "android";
  }
  return "desktop";
}

export function getMapsUrl(
  rec: Pick<RecommendationItem, "lat" | "lng" | "name" | "googleMapsUrl">,
  platform: MapPlatform
): string {
  if (platform === "ios") {
    return `https://maps.apple.com/?ll=${rec.lat},${rec.lng}&q=${encodeURIComponent(rec.name)}`;
  }
  if (platform === "android") {
    return `geo:${rec.lat},${rec.lng}?q=${rec.lat},${rec.lng}(${encodeURIComponent(rec.name)})`;
  }
  return rec.googleMapsUrl;
}

/** Parse a resolved Google Maps place URL into name + lat/lng */
export function parseGoogleMapsPlaceUrl(resolvedUrl: string): {
  name: string | null;
  lat: number | null;
  lng: number | null;
} {
  let name: string | null = null;
  let lat: number | null = null;
  let lng: number | null = null;

  const placeMatch = resolvedUrl.match(/\/maps\/place\/([^/@?]+)/);
  if (placeMatch?.[1]) {
    try {
      name = decodeURIComponent(placeMatch[1].replace(/\+/g, " ")).trim();
    } catch {
      name = placeMatch[1].replace(/\+/g, " ").trim();
    }
  }

  // Prefer exact pin coordinates (!3d<lat>!4d<lng>) over viewport center (@lat,lng)
  const exactMatch = resolvedUrl.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (exactMatch) {
    lat = Number(exactMatch[1]);
    lng = Number(exactMatch[2]);
  } else {
    const atMatch = resolvedUrl.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
    if (atMatch) {
      lat = Number(atMatch[1]);
      lng = Number(atMatch[2]);
    }
  }

  return {
    name,
    lat: lat !== null && Number.isFinite(lat) ? lat : null,
    lng: lng !== null && Number.isFinite(lng) ? lng : null,
  };
}

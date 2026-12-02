import type { StyleSpecification } from "maplibre-gl";

const POSITRON_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

let cachedStylePromise: Promise<StyleSpecification | string> | null = null;

/**
 * Fetches OpenFreeMap's free Positron vector style (cached in-memory across
 * React Strict Mode double-mounts) and transforms it into a custom editorial
 * Cabo wedding palette (warm ivory sand, muted Baja coastal sea, soft #9CA986
 * wedding sage parks, crisp white roads, charcoal labels).
 */
export async function buildCaboWeddingMapStyle(): Promise<StyleSpecification | string> {
  if (!cachedStylePromise) {
    cachedStylePromise = fetchAndTransformStyle();
  }
  const style = await cachedStylePromise;
  return typeof style === "string" ? style : structuredClone(style);
}

async function fetchAndTransformStyle(): Promise<StyleSpecification | string> {
  try {
    const res = await fetch(POSITRON_STYLE_URL);
    if (!res.ok) return POSITRON_STYLE_URL;
    const style = (await res.json()) as StyleSpecification;

    const layers = style.layers
      .filter(
        (layer) =>
          layer.id !== "highway-shield-non-us" &&
          layer.id !== "highway-shield-us-interstate" &&
          layer.id !== "road_shield_us"
      )
      .map((layer) => {
      const id = layer.id;
      const paint = { ...(layer.paint as Record<string, unknown> | undefined) };

      if (id === "background") {
        paint["background-color"] = "#F6F3EC"; // Warm ivory desert sand
      } else if (id === "water") {
        paint["fill-color"] = "#D3E1E5"; // Muted Sea of Cortez blue-sage
      } else if (id === "waterway") {
        paint["line-color"] = "#C1D3D8";
      } else if (id === "park") {
        paint["fill-color"] = "#DDE4D4"; // Soft wedding sage
      } else if (id === "landcover_wood") {
        paint["fill-color"] = "#CFD9C3"; // Deeper sage tint
        paint["fill-opacity"] = 0.55;
      } else if (id === "landuse_residential") {
        paint["fill-color"] = "#EFECE3";
        paint["fill-opacity"] = 0.7;
      } else if (id === "building") {
        paint["fill-color"] = "#EAE5DA";
        paint["fill-outline-color"] = "#DFD9CC";
      } else if (
        id === "highway_motorway_inner" ||
        id === "highway_motorway_bridge_inner" ||
        id === "highway_major_inner" ||
        id === "tunnel_motorway_inner"
      ) {
        paint["line-color"] = "#FFFFFF";
      } else if (
        id === "highway_motorway_casing" ||
        id === "highway_motorway_bridge_casing" ||
        id === "highway_major_casing" ||
        id === "tunnel_motorway_casing"
      ) {
        paint["line-color"] = "#DDD6C7";
      } else if (id === "highway_minor" || id === "highway_major_subtle" || id === "highway_motorway_subtle") {
        paint["line-color"] = "#FCFBF8";
      } else if (id === "highway_path") {
        paint["line-color"] = "#E4DEC8";
      } else if (
        id === "water_name_point_label" ||
        id === "water_name_line_label" ||
        id === "waterway_line_label"
      ) {
        paint["text-color"] = "#627F88";
        paint["text-halo-color"] = "#D3E1E5";
        paint["text-halo-width"] = 1.5;
      } else if (id.startsWith("label_")) {
        paint["text-color"] = "#3E3C38";
        paint["text-halo-color"] = "#F6F3EC";
        paint["text-halo-width"] = 1.5;
      } else if (id.startsWith("highway-name-")) {
        paint["text-color"] = "#7A756B";
        paint["text-halo-color"] = "#F6F3EC";
      } else if (id === "airport") {
        paint["text-color"] = "#5A6550";
        paint["text-halo-color"] = "#F6F3EC";
      }

      return {
        ...layer,
        paint,
      } as StyleSpecification["layers"][number];
    });

    return {
      ...style,
      layers,
    };
  } catch {
    return POSITRON_STYLE_URL;
  }
}

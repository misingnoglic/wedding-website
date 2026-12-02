import type { StyleSpecification } from "maplibre-gl";

const POSITRON_STYLE_URL = "https://tiles.openfreemap.org/styles/positron";

let cachedStylePromise: Promise<StyleSpecification | string> | null = null;

/**
 * Fetches OpenFreeMap's free Positron vector style (cached in-memory across
 * React Strict Mode double-mounts) and transforms it into the bespoke
 * Sage & Ivory Stationery wedding palette (warm ivory land, misty #D7E1D8
 * sage ocean, #9CA986-inspired sage parks, crisp white roads, and uppercase
 * tracked editorial labels).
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
        const layout = { ...(layer.layout as Record<string, unknown> | undefined) };

        if (id === "background") {
          paint["background-color"] = "#FAF9F6"; // Warm ivory stationery land
        } else if (id === "water") {
          paint["fill-color"] = "#D7E1D8"; // Misty wedding sage ocean
        } else if (id === "waterway") {
          paint["line-color"] = "#BFCDBD";
        } else if (id === "park") {
          paint["fill-color"] = "#CAD5BD"; // Richer #9CA986 sage
        } else if (id === "landcover_wood") {
          paint["fill-color"] = "#B9C7A8";
          paint["fill-opacity"] = 0.55;
        } else if (id === "landuse_residential") {
          paint["fill-color"] = "#F3F2EC";
          paint["fill-opacity"] = 0.6;
        } else if (id === "building") {
          paint["fill-color"] = "#ECECE4";
          paint["fill-outline-color"] = "#DFE0D5";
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
          paint["line-color"] = "#D3D7CC";
        } else if (
          id === "highway_minor" ||
          id === "highway_major_subtle" ||
          id === "highway_motorway_subtle"
        ) {
          paint["line-color"] = "#F3F2EC";
        } else if (id === "highway_path") {
          paint["line-color"] = "#DCE0D4";
        } else if (
          id === "water_name_point_label" ||
          id === "water_name_line_label" ||
          id === "waterway_line_label"
        ) {
          paint["text-color"] = "#627362";
          paint["text-halo-color"] = "#D7E1D8";
          paint["text-halo-width"] = 1.5;
          layout["text-transform"] = "uppercase";
          layout["text-letter-spacing"] = 0.14;
        } else if (id.startsWith("label_")) {
          paint["text-color"] = "#1F211E";
          paint["text-halo-color"] = "#FAF9F6";
          paint["text-halo-width"] = 1.8;
          layout["text-transform"] = "uppercase";
          layout["text-letter-spacing"] = 0.12;
        } else if (id.startsWith("highway-name-")) {
          paint["text-color"] = "#787C73";
          paint["text-halo-color"] = "#FAF9F6";
        } else if (id === "airport") {
          paint["text-color"] = "#4D5944";
          paint["text-halo-color"] = "#FAF9F6";
          layout["text-transform"] = "uppercase";
        }

        return {
          ...layer,
          paint,
          ...(Object.keys(layout).length > 0 ? { layout } : {}),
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

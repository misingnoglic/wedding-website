"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import ScrollPastHeader from "../components/ScrollPastHeader";
import {
  AREAS,
  type AreaId,
  CATEGORIES,
  CATEGORY_ORDER,
  type CategoryId,
  type MapPlatform,
  type RecommendationItem,
  THE_CAPE,
  detectMapPlatform,
  estimateDriveFromCape,
  getMapsUrl,
} from "@/lib/recommendations";
import { buildCaboWeddingMapStyle } from "./caboMapStyle";

export default function RecommendationsClient({
  recommendations,
}: {
  recommendations: RecommendationItem[];
}) {
  const [selectedArea, setSelectedArea] = useState<AreaId>("all");
  const [selectedCategory, setSelectedCategory] = useState<CategoryId | "all">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"map" | "list">("map");
  const [mapReady, setMapReady] = useState(false);
  const [platform, setPlatform] = useState<MapPlatform>("desktop");

  useEffect(() => {
    setPlatform(detectMapPlatform());
  }, []);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<Map<string, { marker: maplibregl.Marker; btn: HTMLButtonElement; wrapper: HTMLDivElement }>>(
    new Map()
  );
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return recommendations.filter((rec) => {
      if (selectedArea !== "all" && rec.area !== selectedArea) return false;
      if (selectedCategory !== "all" && rec.category !== selectedCategory) return false;
      if (q) {
        const haystack = [rec.name, rec.neighborhood, rec.note ?? "", ...rec.tags]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [recommendations, selectedArea, selectedCategory, searchQuery]);

  const activePlace: RecommendationItem | null = useMemo(
    () => recommendations.find((r) => r.id === activeId) ?? null,
    [recommendations, activeId]
  );

  // Category counts for the currently selected area
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: 0 };
    for (const r of recommendations) {
      if (selectedArea !== "all" && r.area !== selectedArea) continue;
      counts.all += 1;
      counts[r.category] = (counts[r.category] ?? 0) + 1;
    }
    return counts;
  }, [recommendations, selectedArea]);

  // Fit map bounds to a set of recommendations (optionally including The Cape)
  const fitMapToPlaces = (places: RecommendationItem[], includeCape = false) => {
    const map = mapRef.current;
    if (!map) return;

    const coords: [number, number][] = places.map((p) => [p.lng, p.lat]);
    if (includeCape || coords.length === 0) {
      coords.push([THE_CAPE.lng, THE_CAPE.lat]);
    }

    if (coords.length === 1) {
      map.flyTo({ center: coords[0], zoom: 15, duration: 750 });
      return;
    }

    const bounds = new maplibregl.LngLatBounds(coords[0], coords[0]);
    for (const c of coords) bounds.extend(c);
    map.fitBounds(bounds, {
      padding: { top: 70, bottom: 130, left: 56, right: 56 },
      maxZoom: 15.5,
      duration: 800,
    });
  };

  // Initialize MapLibre GL JS with custom Cabo Sand & Sage editorial style
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container) return;
    let cancelled = false;
    let mapInstance: maplibregl.Map | null = null;
    let resizeObserver: ResizeObserver | null = null;

    (async () => {
      maplibregl.setWorkerUrl("/maplibre-gl-worker.js");
      const style = await buildCaboWeddingMapStyle();
      if (cancelled || !mapContainerRef.current) return;

      // Clear any leftover DOM children from a prior Strict Mode mount
      mapContainerRef.current.innerHTML = "";

      mapInstance = new maplibregl.Map({
        container: mapContainerRef.current,
        style,
        center: [-109.82, 22.97],
        zoom: 10.6,
        attributionControl: false,
      });
      mapRef.current = mapInstance;

      resizeObserver = new ResizeObserver(() => {
        mapInstance?.resize();
      });
      resizeObserver.observe(mapContainerRef.current);

      mapInstance.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
      mapInstance.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
      mapInstance.on("click", () => setActiveId(null));
      mapInstance.on("error", (e) => {
        if (e?.error) console.error("MapLibre error:", e.error);
      });

      const onMapReady = () => {
        if (cancelled || !mapInstance) return;
        mapInstance.resize();

        // Add permanent anchor marker for The Cape
        const capeEl = document.createElement("div");
        capeEl.className = "group cursor-pointer select-none";
        capeEl.innerHTML = `
          <div style="
            display: inline-flex;
            align-items: center;
            gap: 6px;
            background: #18181B;
            color: #FFFFFF;
            padding: 5px 10px;
            border-radius: 9999px;
            border: 2px solid #FFFFFF;
            box-shadow: 0 6px 18px rgba(0,0,0,0.22);
            font-size: 11px;
            letter-spacing: 0.08em;
            text-transform: uppercase;
            font-weight: 600;
            white-space: nowrap;
          ">
            <span style="width: 8px; height: 8px; border-radius: 9999px; background: #9CA986; display: inline-block;"></span>
            The Cape
          </div>
        `;
        capeEl.title = "The Cape, a Thompson Hotel — Wedding Venue";
        capeEl.addEventListener("click", () => {
          mapInstance?.flyTo({ center: [THE_CAPE.lng, THE_CAPE.lat], zoom: 14.5, duration: 750 });
        });

        new maplibregl.Marker({ element: capeEl, anchor: "center" })
          .setLngLat([THE_CAPE.lng, THE_CAPE.lat])
          .addTo(mapInstance);

        setMapReady(true);
      };

      if (mapInstance.loaded()) {
        onMapReady();
      } else {
        mapInstance.once("load", onMapReady);
      }
    })();

    return () => {
      cancelled = true;
      setMapReady(false);
      resizeObserver?.disconnect();
      markersRef.current.forEach(({ marker }) => marker.remove());
      markersRef.current.clear();
      mapInstance?.remove();
      mapRef.current = null;
    };
  }, []);

  // Resize map when switching back to Map tab on mobile
  useEffect(() => {
    if (mobileView === "map" && mapRef.current) {
      requestAnimationFrame(() => mapRef.current?.resize());
    }
  }, [mobileView]);

  // Sync filtered recommendation markers on the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    // Remove previous markers
    markersRef.current.forEach(({ marker }) => marker.remove());
    markersRef.current.clear();

    for (const rec of filtered) {
      const cat = CATEGORIES[rec.category];
      // Outer wrapper is owned by MapLibre (position: absolute + transform: translate).
      // Never override position or transform on wrapper!
      const wrapper = document.createElement("div");

      const btn = document.createElement("button");
      btn.type = "button";
      btn.setAttribute("aria-label", rec.name);
      btn.title = rec.name;
      btn.dataset.recId = rec.id;
      btn.style.cssText = `
        width: 34px;
        height: 34px;
        border-radius: 9999px;
        background: #FFFFFF;
        border: 2.5px solid ${cat.color};
        box-shadow: 0 4px 12px rgba(24, 24, 27, 0.18);
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 14px;
        cursor: pointer;
        transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1), background-color 180ms ease, box-shadow 180ms ease;
        position: relative;
      `;
      btn.innerHTML = `<span style="line-height:1;">${cat.glyph}</span>`;

      if (rec.note) {
        const dot = document.createElement("span");
        dot.style.cssText = `
          position: absolute;
          top: -3px;
          right: -3px;
          width: 10px;
          height: 10px;
          border-radius: 9999px;
          background: #9CA986;
          border: 2px solid #FFFFFF;
        `;
        btn.appendChild(dot);
      }

      btn.addEventListener("mouseenter", () => setHoveredId(rec.id));
      btn.addEventListener("mouseleave", () => setHoveredId((prev) => (prev === rec.id ? null : prev)));
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        setActiveId(rec.id);
        map.flyTo({
          center: [rec.lng, rec.lat],
          zoom: Math.max(map.getZoom(), 15),
          duration: 650,
        });
        const card = cardRefs.current.get(rec.id);
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });

      wrapper.appendChild(btn);

      const marker = new maplibregl.Marker({ element: wrapper, anchor: "center" })
        .setLngLat([rec.lng, rec.lat])
        .addTo(map);

      markersRef.current.set(rec.id, { marker, btn, wrapper });
    }

    fitMapToPlaces(filtered, selectedArea === "all" || selectedArea === "csl");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, mapReady]);

  // Highlight active / hovered marker styles without touching MapLibre's wrapper transform
  useEffect(() => {
    markersRef.current.forEach(({ btn, wrapper }, id) => {
      const rec = recommendations.find((r) => r.id === id);
      const catColor = rec ? CATEGORIES[rec.category].color : "#18181B";
      const isActive = id === activeId;
      const isHovered = id === hoveredId;

      if (isActive) {
        btn.style.transform = "scale(1.24)";
        btn.style.background = "#18181B";
        btn.style.borderColor = "#9CA986";
        btn.style.boxShadow = "0 8px 24px rgba(24,24,27,0.35)";
        wrapper.style.zIndex = "30";
      } else if (isHovered) {
        btn.style.transform = "scale(1.14)";
        btn.style.background = "#F6F3EC";
        btn.style.borderColor = "#18181B";
        btn.style.boxShadow = "0 6px 18px rgba(24,24,27,0.24)";
        wrapper.style.zIndex = "20";
      } else {
        btn.style.transform = "scale(1)";
        btn.style.background = "#FFFFFF";
        btn.style.borderColor = catColor;
        btn.style.boxShadow = "0 4px 12px rgba(24,24,27,0.18)";
        wrapper.style.zIndex = "10";
      }
    });
  }, [recommendations, activeId, hoveredId]);

  const handleSelectCard = (rec: RecommendationItem, switchToMapOnMobile = false) => {
    setActiveId(rec.id);
    if (switchToMapOnMobile) {
      setMobileView("map");
    }
    const map = mapRef.current;
    if (map) {
      map.flyTo({
        center: [rec.lng, rec.lat],
        zoom: 15.5,
        duration: 750,
      });
    }
  };

  return (
    <>
      <ScrollPastHeader />
      <div className="w-full h-[100dvh] flex flex-col overflow-hidden">
        {/* Compact Editorial Page Header */}
        <section className="w-full shrink-0 bg-white border-b border-zinc-200/80">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-3.5 pb-3 md:pt-5 md:pb-4">
            <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-2.5 md:gap-4">
              <div className="text-center md:text-left">
                <h1 className="text-4xl md:text-5xl font-script leading-none mb-1">
                  Cabo Recommendations
                </h1>
                <p className="text-xs sm:text-sm font-karla text-zinc-500">
                  Our favorite spots for tacos, sunset cocktails, long dinners &amp; beach-day essentials around Los Cabos.
                </p>
              </div>

            {/* Area Quick-Jump Segmented Control */}
            <div className="flex justify-center md:justify-end">
              <div className="inline-flex bg-zinc-100 rounded-full p-1 shadow-inner">
                {AREAS.map((area) => {
                  const active = selectedArea === area.id;
                  return (
                    <button
                      key={area.id}
                      type="button"
                      onClick={() => setSelectedArea(area.id)}
                      className={`px-3.5 sm:px-4 py-1.5 rounded-full font-karla text-xs uppercase tracking-wider font-semibold transition-all duration-200 cursor-pointer ${
                        active
                          ? "bg-black text-white shadow-sm"
                          : "text-zinc-500 hover:text-black"
                      }`}
                    >
                      {area.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Category Filter Pills + Search */}
          <div className="mt-3 md:mt-4 flex flex-col lg:flex-row lg:items-center gap-2.5">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 lg:pb-0 flex-1">
              <button
                type="button"
                onClick={() => setSelectedCategory("all")}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-karla font-semibold tracking-wide transition-all cursor-pointer border ${
                  selectedCategory === "all"
                    ? "bg-sage text-white border-sage shadow-xs"
                    : "bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400 hover:text-black"
                }`}
              >
                All ({categoryCounts.all ?? 0})
              </button>
              {CATEGORY_ORDER.map((catId) => {
                const cat = CATEGORIES[catId];
                const count = categoryCounts[catId] ?? 0;
                if (count === 0) return null;
                const active = selectedCategory === catId;
                return (
                  <button
                    key={catId}
                    type="button"
                    onClick={() => setSelectedCategory(active ? "all" : catId)}
                    className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-karla font-semibold tracking-wide transition-all cursor-pointer border ${
                      active
                        ? "bg-black text-white border-black shadow-xs"
                        : "bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400 hover:text-black"
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: active ? "#9CA986" : cat.color }}
                    />
                    {cat.label}
                    <span className={active ? "text-zinc-300" : "text-zinc-400"}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search Input */}
            <div className="relative w-full lg:w-64 shrink-0">
              <svg
                className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-4.35-4.35m0 0A7.5 7.5 0 1010.5 18a7.5 7.5 0 006.15-3.35z"
                />
              </svg>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search tacos, vegan, rooftop..."
                className="w-full pl-9 pr-8 py-1.5 rounded-full bg-zinc-50 border border-zinc-200 text-sm font-karla text-zinc-800 placeholder:text-zinc-400 focus:outline-none focus:border-sage focus:bg-white transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-black text-xs"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Mobile Map / List Switcher */}
          <div className="mt-2.5 flex lg:hidden justify-center">
            <div className="inline-flex bg-zinc-100 rounded-full p-1 w-full max-w-xs">
              <button
                type="button"
                onClick={() => setMobileView("map")}
                className={`flex-1 py-1.5 rounded-full font-karla text-xs uppercase tracking-wider font-semibold transition-all ${
                  mobileView === "map" ? "bg-black text-white shadow-sm" : "text-zinc-500"
                }`}
              >
                Map View
              </button>
              <button
                type="button"
                onClick={() => setMobileView("list")}
                className={`flex-1 py-1.5 rounded-full font-karla text-xs uppercase tracking-wider font-semibold transition-all ${
                  mobileView === "list" ? "bg-black text-white shadow-sm" : "text-zinc-500"
                }`}
              >
                List ({filtered.length})
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Main Split-Screen Workspace: exact remaining viewport height (no outer scroll) */}
      <section className="w-full max-w-[1600px] mx-auto flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left List Column */}
        <div
          className={`w-full lg:w-[430px] xl:w-[460px] shrink-0 bg-zinc-50 border-r border-zinc-200/80 flex-1 lg:flex-initial lg:h-full overflow-y-auto ${
            mobileView === "list" ? "block" : "hidden lg:block"
          }`}
        >
          <div className="p-4 sm:p-5 space-y-3">
            {/* Count + Legend Row */}
            <div className="flex items-center justify-between text-xs font-karla text-zinc-500 px-1">
              <span>
                Showing <strong className="text-zinc-800">{filtered.length}</strong>{" "}
                {filtered.length === 1 ? "spot" : "spots"}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-sage inline-block" />
                Has A&amp;C note
              </span>
            </div>

            {filtered.length === 0 ? (
              <div className="bg-white border border-zinc-200 rounded-xl p-8 text-center">
                <p className="font-sans text-base text-zinc-800 mb-1">No spots match your filter</p>
                <p className="font-karla text-sm text-zinc-500 mb-4">
                  Try clearing your search or switching back to All Cabo.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedArea("all");
                    setSelectedCategory("all");
                    setSearchQuery("");
                  }}
                  className="px-4 py-2 bg-black text-white font-sans text-xs uppercase tracking-wider rounded-full hover:bg-sage transition-colors cursor-pointer"
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              filtered.map((rec) => {
                const cat = CATEGORIES[rec.category];
                const isActive = rec.id === activeId;
                const driveTime = estimateDriveFromCape(rec.lat, rec.lng);

                return (
                  <div
                    key={rec.id}
                    ref={(node) => {
                      if (node) cardRefs.current.set(rec.id, node);
                      else cardRefs.current.delete(rec.id);
                    }}
                    onMouseEnter={() => setHoveredId(rec.id)}
                    onMouseLeave={() => setHoveredId((prev) => (prev === rec.id ? null : prev))}
                    onClick={() => handleSelectCard(rec)}
                    className={`rounded-xl bg-white p-4 transition-all duration-200 cursor-pointer border ${
                      isActive
                        ? "border-sage ring-2 ring-sage/25 shadow-md"
                        : "border-zinc-200/90 hover:border-zinc-300 hover:shadow-sm"
                    }`}
                  >
                    {/* Top Meta Row */}
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-karla font-semibold uppercase tracking-wider ${cat.bgClass} ${cat.textClass}`}
                      >
                        <span>{cat.glyph}</span>
                        {cat.shortLabel}
                      </span>
                      <span className="text-[11px] font-karla text-zinc-400">
                        {driveTime}
                      </span>
                    </div>

                    {/* Title & Neighborhood */}
                    <h2 className="font-sans text-lg text-zinc-900 leading-snug">
                      {rec.name}
                    </h2>
                    <p className="font-karla text-xs text-zinc-500 mt-0.5">
                      {rec.neighborhood}
                    </p>

                    {/* Arya & Christa's Note */}
                    {rec.note && (
                      <div className="mt-3 rounded-lg bg-sage/10 border-l-2 border-sage px-3 py-2.5">
                        <p className="text-[10px] font-sans uppercase tracking-widest text-sage font-semibold mb-1">
                          Arya &amp; Christa&apos;s Note
                        </p>
                        <p className="font-karla text-sm text-zinc-700 leading-relaxed">
                          {rec.note}
                        </p>
                      </div>
                    )}

                    {/* Tags */}
                    {rec.tags && rec.tags.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {rec.tags.map((tag) => (
                          <span
                            key={tag}
                            className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-600 font-karla text-[11px]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Action Links */}
                    <div className="mt-3.5 pt-3 border-t border-zinc-100 flex items-center justify-between gap-2">
                      <a
                        href={getMapsUrl(rec, platform)}
                        target={platform === "desktop" ? "_blank" : undefined}
                        rel={platform === "desktop" ? "noopener noreferrer" : undefined}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-black text-white font-karla text-xs font-medium hover:bg-sage transition-colors"
                      >
                        Open in Maps ↗
                      </a>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectCard(rec, true);
                        }}
                        className="text-xs font-karla font-semibold text-zinc-500 hover:text-sage transition-colors cursor-pointer"
                      >
                        Pin on map →
                      </button>
                    </div>
                  </div>
                );
              })
            )}

            {/* Friendly guest note */}
            <div className="rounded-xl bg-white/80 border border-dashed border-zinc-300 px-4 py-3.5 text-center">
              <p className="font-karla text-xs sm:text-sm text-zinc-600">
                Have a favorite Cabo spot we should add?{" "}
                <Link
                  href="/contact"
                  className="font-semibold text-zinc-900 underline decoration-sage underline-offset-2 hover:text-sage transition-colors"
                >
                  Let us know
                </Link>{" "}
                and we&apos;ll put it on the map!
              </p>
            </div>
          </div>
        </div>

        {/* Right Interactive Map Column — fills exact remaining viewport height */}
        <div
          className={`relative w-full flex-1 min-h-0 bg-[#D3E1E5] overflow-hidden ${
            mobileView === "map" ? "block" : "hidden lg:block"
          }`}
        >
          <div className="absolute inset-0">
            <div ref={mapContainerRef} style={{ width: "100%", height: "100%" }} />
          </div>

          {/* Floating Map Controls (Top-Left) */}
          <div className="absolute top-4 left-4 z-10 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fitMapToPlaces(filtered, true)}
              className="px-3.5 py-2 rounded-full bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-md text-xs font-karla font-semibold text-zinc-800 hover:bg-black hover:text-white transition-colors cursor-pointer"
            >
              Fit All Pins
            </button>
            <button
              type="button"
              onClick={() =>
                mapRef.current?.flyTo({
                  center: [THE_CAPE.lng, THE_CAPE.lat],
                  zoom: 14.2,
                  duration: 750,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-md text-xs font-karla font-semibold text-zinc-800 hover:bg-black hover:text-white transition-colors cursor-pointer"
            >
              <span className="w-2 h-2 rounded-full bg-sage" />
              The Cape
            </button>
          </div>

          {/* Floating Active Place Preview Card (Bottom of Map) */}
          {activePlace && (
            <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-[390px] z-20">
              <div className="bg-white/95 backdrop-blur-md rounded-2xl border border-zinc-200/90 shadow-xl p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-karla font-semibold uppercase tracking-wider ${
                          CATEGORIES[activePlace.category].bgClass
                        } ${CATEGORIES[activePlace.category].textClass}`}
                      >
                        {CATEGORIES[activePlace.category].glyph}{" "}
                        {CATEGORIES[activePlace.category].shortLabel}
                      </span>
                      <span className="text-[11px] font-karla text-zinc-400">
                        {estimateDriveFromCape(activePlace.lat, activePlace.lng)}
                      </span>
                    </div>
                    <h3 className="font-sans text-lg text-zinc-900 leading-tight">
                      {activePlace.name}
                    </h3>
                    <p className="font-karla text-xs text-zinc-500 mt-0.5">
                      {activePlace.neighborhood}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveId(null)}
                    aria-label="Close preview"
                    className="w-7 h-7 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-500 hover:text-black flex items-center justify-center text-xs shrink-0 cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                {activePlace.note && (
                  <div className="mt-3 rounded-lg bg-sage/12 border-l-2 border-sage px-3 py-2">
                    <p className="font-karla text-xs sm:text-sm text-zinc-700 leading-relaxed">
                      {activePlace.note}
                    </p>
                  </div>
                )}

                <div className="mt-3">
                  <a
                    href={getMapsUrl(activePlace, platform)}
                    target={platform === "desktop" ? "_blank" : undefined}
                    rel={platform === "desktop" ? "noopener noreferrer" : undefined}
                    className="block w-full text-center py-2 px-3 rounded-full bg-black text-white font-karla text-xs font-semibold hover:bg-sage transition-colors"
                  >
                    Open in Maps ↗
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
    </>
  );
}

"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AREAS,
  CATEGORIES,
  CATEGORY_ORDER,
  type AreaId,
  type CategoryId,
  type PlaceAreaId,
  type RecommendationItem,
  estimateDriveFromCape,
} from "@/lib/recommendations";
import {
  deleteRecommendation,
  resolveMapsLinkAction,
  saveRecommendation,
  toggleRecommendationPublished,
} from "@/app/actions/recommendations";

interface FormState {
  id?: string;
  googleMapsUrl: string;
  name: string;
  category: CategoryId;
  area: PlaceAreaId;
  neighborhood: string;
  note: string;
  tagsText: string;
  lat: string;
  lng: string;
  isFeatured: boolean;
  isPublished: boolean;
  sortOrder: string;
}

const EMPTY_FORM: FormState = {
  googleMapsUrl: "",
  name: "",
  category: "dining",
  area: "csl",
  neighborhood: "",
  note: "",
  tagsText: "",
  lat: "",
  lng: "",
  isFeatured: false,
  isPublished: true,
  sortOrder: "100",
};

function itemToForm(item: RecommendationItem): FormState {
  return {
    id: item.id,
    googleMapsUrl: item.googleMapsUrl,
    name: item.name,
    category: item.category,
    area: item.area,
    neighborhood: item.neighborhood,
    note: item.note ?? "",
    tagsText: item.tags.join(", "),
    lat: String(item.lat),
    lng: String(item.lng),
    isFeatured: item.isFeatured,
    isPublished: item.isPublished,
    sortOrder: String(item.sortOrder),
  };
}

export default function RecommendationsAdmin({
  initialItems,
  canEdit = true,
}: {
  initialItems: RecommendationItem[];
  canEdit?: boolean;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [search, setSearch] = useState("");
  const [areaFilter, setAreaFilter] = useState<AreaId>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryId | "all">("all");
  const [onlyMissingNotes, setOnlyMissingNotes] = useState(false);

  const [editingForm, setEditingForm] = useState<FormState | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveMsg, setResolveMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const stats = useMemo(() => {
    const total = initialItems.length;
    const published = initialItems.filter((i) => i.isPublished).length;
    const withNotes = initialItems.filter((i) => Boolean(i.note?.trim())).length;
    return { total, published, withNotes, missingNotes: total - withNotes };
  }, [initialItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return initialItems.filter((item) => {
      if (areaFilter !== "all" && item.area !== areaFilter) return false;
      if (categoryFilter !== "all" && item.category !== categoryFilter) return false;
      if (onlyMissingNotes && item.note?.trim()) return false;
      if (q) {
        const hay = [item.name, item.neighborhood, item.note ?? "", ...item.tags]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [initialItems, search, areaFilter, categoryFilter, onlyMissingNotes]);

  const openNew = () => {
    const maxSort = initialItems.reduce((m, i) => Math.max(m, i.sortOrder), 0);
    setEditingForm({ ...EMPTY_FORM, sortOrder: String(maxSort + 10) });
    setResolveMsg(null);
    setFormError(null);
  };

  const openEdit = (item: RecommendationItem) => {
    setEditingForm(itemToForm(item));
    setResolveMsg(null);
    setFormError(null);
  };

  const handleResolveUrl = async () => {
    if (!editingForm?.googleMapsUrl.trim()) return;
    setResolving(true);
    setResolveMsg(null);
    setFormError(null);
    try {
      const res = await resolveMapsLinkAction(editingForm.googleMapsUrl);
      if (res.error) {
        setResolveMsg({ type: "err", text: res.error });
        if (res.name && !editingForm.name) {
          setEditingForm((prev) => (prev ? { ...prev, name: res.name ?? prev.name } : prev));
        }
      } else {
        setEditingForm((prev) =>
          prev
            ? {
                ...prev,
                googleMapsUrl: res.googleMapsUrl,
                name: res.name || prev.name,
                lat: res.lat !== null ? String(res.lat) : prev.lat,
                lng: res.lng !== null ? String(res.lng) : prev.lng,
                area: res.area ?? prev.area,
                neighborhood: res.neighborhood || prev.neighborhood,
              }
            : prev
        );
        setResolveMsg({
          type: "ok",
          text: `Resolved "${res.name ?? "place"}" (${res.lat?.toFixed(4)}, ${res.lng?.toFixed(4)}).`,
        });
      }
    } catch {
      setResolveMsg({ type: "err", text: "Failed to resolve link." });
    } finally {
      setResolving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingForm) return;
    setSaving(true);
    setFormError(null);

    const tags = editingForm.tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    const res = await saveRecommendation({
      id: editingForm.id,
      name: editingForm.name,
      category: editingForm.category,
      area: editingForm.area,
      neighborhood: editingForm.neighborhood,
      note: editingForm.note.trim() || null,
      tags,
      lat: Number(editingForm.lat),
      lng: Number(editingForm.lng),
      googleMapsUrl: editingForm.googleMapsUrl,
      isFeatured: editingForm.isFeatured,
      isPublished: editingForm.isPublished,
      sortOrder: Number(editingForm.sortOrder) || 0,
    });

    setSaving(false);
    if (res.error) {
      setFormError(res.error);
      return;
    }

    setEditingForm(null);
    startTransition(() => router.refresh());
  };

  const handleTogglePublished = (item: RecommendationItem) => {
    startTransition(async () => {
      await toggleRecommendationPublished(item.id, !item.isPublished);
      router.refresh();
    });
  };

  const handleDelete = (item: RecommendationItem) => {
    if (!window.confirm(`Delete "${item.name}" from recommendations?`)) return;
    startTransition(async () => {
      await deleteRecommendation(item.id);
      router.refresh();
    });
  };

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-6">
        <div>
          <div className="flex items-center gap-3 text-xs font-karla uppercase tracking-wider text-zinc-500 mb-1">
            <Link href="/admin" className="hover:text-black transition-colors">
              ← Admin Dashboard
            </Link>
            <span>·</span>
            <Link href="/recommendations" className="text-sage hover:underline">
              View Live Map ↗
            </Link>
          </div>
          <h1 className="text-3xl font-sans tracking-tight text-zinc-900">
            Cabo Recommendations
          </h1>
          <p className="text-sm font-karla text-zinc-500 mt-1">
            Paste any Google Maps link to auto-fill coordinates, then add your personal note.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={openNew}
            className="px-5 py-2.5 rounded-full bg-black text-white font-karla text-xs uppercase tracking-wider font-semibold hover:bg-sage transition-colors cursor-pointer shrink-0"
          >
            + Add Spot
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <div className="bg-white rounded-2xl border border-zinc-200 p-4">
          <p className="text-[11px] font-karla uppercase tracking-wider text-zinc-400">Total Spots</p>
          <p className="text-2xl font-sans text-zinc-900 mt-0.5">{stats.total}</p>
        </div>
        <div className="bg-white rounded-2xl border border-zinc-200 p-4">
          <p className="text-[11px] font-karla uppercase tracking-wider text-zinc-400">Published</p>
          <p className="text-2xl font-sans text-zinc-900 mt-0.5">{stats.published}</p>
        </div>
        <div className="bg-white rounded-2xl border border-zinc-200 p-4">
          <p className="text-[11px] font-karla uppercase tracking-wider text-zinc-400">With A&amp;C Note</p>
          <p className="text-2xl font-sans text-sage mt-0.5">{stats.withNotes}</p>
        </div>
        <button
          type="button"
          onClick={() => setOnlyMissingNotes((v) => !v)}
          className={`text-left rounded-2xl border p-4 transition-colors cursor-pointer ${
            onlyMissingNotes
              ? "bg-amber-50 border-amber-300"
              : "bg-white border-zinc-200 hover:border-zinc-300"
          }`}
        >
          <p className="text-[11px] font-karla uppercase tracking-wider text-zinc-400">
            Needs Note {onlyMissingNotes ? "(Filtered)" : ""}
          </p>
          <p className="text-2xl font-sans text-zinc-900 mt-0.5">{stats.missingNotes}</p>
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-zinc-200 p-4 mb-6 flex flex-col md:flex-row gap-3 items-stretch md:items-center">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search name, neighborhood, note, tag..."
          className="flex-1 px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-karla focus:outline-none focus:border-sage"
        />
        <select
          value={areaFilter}
          onChange={(e) => setAreaFilter(e.target.value as AreaId)}
          className="px-3 py-2 rounded-xl border border-zinc-200 text-sm font-karla bg-white"
        >
          {AREAS.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label}
            </option>
          ))}
        </select>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as CategoryId | "all")}
          className="px-3 py-2 rounded-xl border border-zinc-200 text-sm font-karla bg-white"
        >
          <option value="all">All Categories</option>
          {CATEGORY_ORDER.map((cid) => (
            <option key={cid} value={cid}>
              {CATEGORIES[cid].glyph} {CATEGORIES[cid].label}
            </option>
          ))}
        </select>
      </div>

      {/* List */}
      <div className="space-y-3">
        {filtered.map((item) => {
          const cat = CATEGORIES[item.category];
          return (
            <div
              key={item.id}
              className={`bg-white rounded-2xl border p-4 sm:p-5 transition-opacity ${
                item.isPublished ? "border-zinc-200" : "border-dashed border-zinc-300 opacity-65"
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-karla font-semibold uppercase tracking-wider ${cat.bgClass} ${cat.textClass}`}
                    >
                      {cat.glyph} {cat.shortLabel}
                    </span>
                    <span className="text-xs font-karla text-zinc-400">
                      {item.area === "sjd" ? "San José del Cabo" : "Cabo San Lucas"} ·{" "}
                      {estimateDriveFromCape(item.lat, item.lng)}
                    </span>
                    {item.isFeatured && (
                      <span className="px-2 py-0.5 rounded-full bg-sage/20 text-zinc-800 text-[10px] font-karla font-semibold uppercase tracking-wider">
                        Featured
                      </span>
                    )}
                    {!item.isPublished && (
                      <span className="px-2 py-0.5 rounded-full bg-zinc-200 text-zinc-600 text-[10px] font-karla font-semibold uppercase tracking-wider">
                        Hidden
                      </span>
                    )}
                  </div>

                  <h2 className="font-sans text-lg text-zinc-900">{item.name}</h2>
                  {item.neighborhood && (
                    <p className="font-karla text-xs text-zinc-500">{item.neighborhood}</p>
                  )}

                  {item.note ? (
                    <p className="mt-2.5 text-sm font-karla text-zinc-700 bg-sage/10 border-l-2 border-sage px-3 py-2 rounded-r-lg">
                      {item.note}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs font-karla italic text-zinc-400">
                      No note yet — click Edit to add what you love about this spot.
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={item.googleMapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-full border border-zinc-200 text-xs font-karla text-zinc-600 hover:border-zinc-400 hover:text-black"
                  >
                    Maps ↗
                  </a>
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleTogglePublished(item)}
                        className="px-3 py-1.5 rounded-full border border-zinc-200 text-xs font-karla text-zinc-600 hover:border-zinc-400 hover:text-black cursor-pointer"
                      >
                        {item.isPublished ? "Hide" : "Publish"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="px-3.5 py-1.5 rounded-full bg-black text-white text-xs font-karla font-semibold hover:bg-sage transition-colors cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleDelete(item)}
                        className="px-2.5 py-1.5 rounded-full text-xs font-karla text-red-600 hover:bg-red-50 cursor-pointer"
                        aria-label={`Delete ${item.name}`}
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {filtered.length === 0 && (
          <div className="bg-white rounded-2xl border border-zinc-200 p-10 text-center font-karla text-zinc-500">
            No recommendations match your filters.
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {editingForm && (
        <div
          className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setEditingForm(null)}
        >
          <div
            className="bg-white rounded-3xl border border-zinc-200 shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-sans text-xl text-zinc-900">
                {editingForm.id ? "Edit Recommendation" : "Add Cabo Recommendation"}
              </h2>
              <button
                type="button"
                onClick={() => setEditingForm(null)}
                className="w-8 h-8 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-600 flex items-center justify-center text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              {/* Paste Google Maps URL + Auto-Fill */}
              <div className="bg-zinc-50 rounded-2xl border border-zinc-200 p-4">
                <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1.5">
                  Google Maps Link
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    required
                    value={editingForm.googleMapsUrl}
                    onChange={(e) =>
                      setEditingForm({ ...editingForm, googleMapsUrl: e.target.value })
                    }
                    placeholder="https://maps.app.goo.gl/..."
                    className="flex-1 px-3.5 py-2 rounded-xl border border-zinc-300 bg-white text-sm font-karla focus:outline-none focus:border-sage"
                  />
                  <button
                    type="button"
                    disabled={resolving || !editingForm.googleMapsUrl.trim()}
                    onClick={handleResolveUrl}
                    className="px-4 py-2 rounded-xl bg-sage text-white font-karla text-xs uppercase tracking-wider font-semibold hover:bg-black transition-colors disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    {resolving ? "Resolving..." : "Auto-Fill Pin"}
                  </button>
                </div>
                {resolveMsg && (
                  <p
                    className={`mt-2 text-xs font-karla ${
                      resolveMsg.type === "ok" ? "text-emerald-700" : "text-red-600"
                    }`}
                  >
                    {resolveMsg.text}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1">
                    Place Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editingForm.name}
                    onChange={(e) => setEditingForm({ ...editingForm, name: e.target.value })}
                    placeholder="e.g. Sead Soul to Table"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-karla focus:outline-none focus:border-sage"
                  />
                </div>

                <div>
                  <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1">
                    Category
                  </label>
                  <select
                    value={editingForm.category}
                    onChange={(e) =>
                      setEditingForm({ ...editingForm, category: e.target.value as CategoryId })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-karla bg-white"
                  >
                    {CATEGORY_ORDER.map((cid) => (
                      <option key={cid} value={cid}>
                        {CATEGORIES[cid].glyph} {CATEGORIES[cid].label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1">
                    Area
                  </label>
                  <select
                    value={editingForm.area}
                    onChange={(e) =>
                      setEditingForm({ ...editingForm, area: e.target.value as PlaceAreaId })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-karla bg-white"
                  >
                    <option value="csl">Cabo San Lucas / Near The Cape</option>
                    <option value="sjd">San José del Cabo</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1">
                    Neighborhood Label
                  </label>
                  <input
                    type="text"
                    value={editingForm.neighborhood}
                    onChange={(e) =>
                      setEditingForm({ ...editingForm, neighborhood: e.target.value })
                    }
                    placeholder="e.g. Misiones del Cabo · Near The Cape"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-karla focus:outline-none focus:border-sage"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1">
                    Arya &amp; Christa&apos;s Note
                  </label>
                  <textarea
                    rows={3}
                    value={editingForm.note}
                    onChange={(e) => setEditingForm({ ...editingForm, note: e.target.value })}
                    placeholder="What to order, vibe, reservation tips..."
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-karla focus:outline-none focus:border-sage"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={editingForm.tagsText}
                    onChange={(e) => setEditingForm({ ...editingForm, tagsText: e.target.value })}
                    placeholder="Healthy, Vegan / GF, Near The Cape"
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-karla focus:outline-none focus:border-sage"
                  />
                </div>

                <div>
                  <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1">
                    Latitude
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editingForm.lat}
                    onChange={(e) => setEditingForm({ ...editingForm, lat: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-mono focus:outline-none focus:border-sage"
                  />
                </div>

                <div>
                  <label className="block text-xs font-karla uppercase tracking-wider text-zinc-500 font-semibold mb-1">
                    Longitude
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    value={editingForm.lng}
                    onChange={(e) => setEditingForm({ ...editingForm, lng: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl border border-zinc-200 text-sm font-mono focus:outline-none focus:border-sage"
                  />
                </div>

                <div className="sm:col-span-2 flex flex-wrap items-center gap-6 pt-1">
                  <label className="inline-flex items-center gap-2 text-sm font-karla text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingForm.isFeatured}
                      onChange={(e) =>
                        setEditingForm({ ...editingForm, isFeatured: e.target.checked })
                      }
                      className="rounded border-zinc-300"
                    />
                    Featured (pin near top)
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm font-karla text-zinc-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editingForm.isPublished}
                      onChange={(e) =>
                        setEditingForm({ ...editingForm, isPublished: e.target.checked })
                      }
                      className="rounded border-zinc-300"
                    />
                    Published on live page
                  </label>
                  <div className="inline-flex items-center gap-2 ml-auto">
                    <span className="text-xs font-karla text-zinc-500">Sort Order</span>
                    <input
                      type="number"
                      value={editingForm.sortOrder}
                      onChange={(e) =>
                        setEditingForm({ ...editingForm, sortOrder: e.target.value })
                      }
                      className="w-20 px-2.5 py-1 rounded-lg border border-zinc-200 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              {formError && (
                <p className="text-xs font-karla text-red-600 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                  {formError}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => setEditingForm(null)}
                  className="px-4 py-2 rounded-full border border-zinc-200 text-xs font-karla font-semibold text-zinc-600 hover:text-black cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-full bg-black text-white text-xs font-karla uppercase tracking-wider font-semibold hover:bg-sage transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {saving ? "Saving..." : "Save Spot"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

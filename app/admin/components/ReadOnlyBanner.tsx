export default function ReadOnlyBanner() {
  return (
    <div className="mb-4 px-4 py-2.5 rounded-xl border border-amber-200 bg-amber-50/90 text-amber-900 text-xs font-karla flex items-center gap-2">
      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-200/70 text-amber-950 font-sans uppercase tracking-wider text-[10px] font-semibold">
        Read-Only
      </span>
      <span>You have read-only admin access. You can browse all data, but edits and actions are disabled.</span>
    </div>
  )
}

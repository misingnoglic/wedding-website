'use client'

import { RowsPhotoAlbum, type Photo } from 'react-photo-album'
import 'react-photo-album/rows.css'
import { Play } from 'lucide-react'
import type { FeedMediaItem, FeedPostItem } from '@/lib/feedData'

interface GridEntry {
  post: FeedPostItem
  media: FeedMediaItem
  mediaIndex: number
}

interface AlbumPhoto extends Photo {
  entry: GridEntry
}

export default function FeedPhotoGrid({
  items,
  onSelect,
}: {
  items: GridEntry[]
  onSelect: (post: FeedPostItem, mediaIndex: number) => void
}) {
  const readyPhotos: AlbumPhoto[] = items
    .filter((item) => Boolean(item.media.thumbUrl ?? item.media.displayUrl))
    .map((entry) => {
      const w = entry.media.width && entry.media.width > 0 ? entry.media.width : 1200
      const h = entry.media.height && entry.media.height > 0 ? entry.media.height : 900
      return {
        key: entry.media.id,
        src: (entry.media.thumbUrl ?? entry.media.displayUrl)!,
        width: w,
        height: h,
        alt: entry.post.caption || 'Wedding photo',
        entry,
      }
    })

  if (readyPhotos.length === 0) {
    return (
      <div className="text-center py-12 bg-white/70 rounded-2xl border border-zinc-200/70">
        <p className="font-karla text-sm text-zinc-500">No photos in the grid yet.</p>
      </div>
    )
  }

  return (
    <RowsPhotoAlbum
      photos={readyPhotos}
      spacing={8}
      targetRowHeight={(containerWidth) => (containerWidth < 480 ? 150 : 230)}
      onClick={({ photo }) => {
        onSelect(photo.entry.post, photo.entry.mediaIndex)
      }}
      componentsProps={{
        button: {
          className:
            'group relative overflow-hidden rounded-xl bg-zinc-100 cursor-pointer focus:outline-none focus:ring-2 focus:ring-sage',
        },
        image: {
          loading: 'lazy',
          className:
            'w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300',
        },
      }}
      render={{
        extras: (_, { photo }) => {
          const { media } = photo.entry
          return (
            <>
              {media.kind === 'video' && (
                <span className="pointer-events-none absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-karla uppercase tracking-wider">
                  <Play className="w-2.5 h-2.5 fill-current" />
                  <span>Video</span>
                </span>
              )}
              {media.tags.length > 0 && (
                <span className="pointer-events-none absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-black/60 text-white text-[11px] font-karla">
                  {media.tags.length} tagged
                </span>
              )}
            </>
          )
        },
      }}
    />
  )
}

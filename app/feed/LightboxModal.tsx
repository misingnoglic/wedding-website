'use client'

import { useEffect, useRef, useState } from 'react'
import useEmblaCarousel from 'embla-carousel-react'
import { ChevronLeft, ChevronRight, Share, X } from 'lucide-react'
import { motion } from 'motion/react'
import type {
  FeedMediaItem,
  FeedPostItem,
  FeedTagItem,
  GuestDirectoryItem,
} from '@/lib/feedData'
import PhotoTagOverlay from './PhotoTagOverlay'

function pauseAllLightboxVideos() {
  if (typeof document === 'undefined') return
  document.querySelectorAll('mux-player').forEach((el) => {
    if (typeof (el as unknown as HTMLMediaElement).pause === 'function') {
      ;(el as unknown as HTMLMediaElement).pause()
    }
  })
}

export default function LightboxModal({
  post,
  initialIndex,
  guestDirectory,
  savingMedia,
  onClose,
  onSaveOrShare,
  onTagAdded,
  onTagRemoved,
}: {
  post: FeedPostItem
  initialIndex: number
  guestDirectory: GuestDirectoryItem[]
  savingMedia: boolean
  onClose: () => void
  onSaveOrShare: (media: FeedMediaItem) => void
  onTagAdded: (mediaId: string, tag: FeedTagItem) => void
  onTagRemoved: (mediaId: string, guestId: string, faceId: string | null) => void
}) {
  const [currentIndex, setCurrentIndex] = useState(initialIndex)
  const backdropPressRef = useRef(false)
  const [emblaRef, emblaApi] = useEmblaCarousel({
    startIndex: initialIndex,
    loop: post.media.length > 1,
    watchDrag: (_api, evt) => {
      if (post.media.length <= 1) return false
      const target = evt.target
      if (target instanceof Element && target.closest('mux-player, input, textarea')) {
        return false
      }
      return true
    },
  })

  // Sync currentIndex with Embla scroll snaps and pause videos on slide change
  useEffect(() => {
    if (!emblaApi) return
    const onSelect = () => {
      setCurrentIndex(emblaApi.selectedScrollSnap())
      pauseAllLightboxVideos()
    }
    emblaApi.on('select', onSelect)
    return () => {
      emblaApi.off('select', onSelect)
    }
  }, [emblaApi])

  // Keyboard navigation (Escape, ArrowLeft, ArrowRight)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
        return
      }
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'ArrowLeft') {
        emblaApi?.scrollPrev()
      } else if (e.key === 'ArrowRight') {
        emblaApi?.scrollNext()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [emblaApi, onClose])

  const activeMedia = post.media[currentIndex] ?? post.media[0]

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="fixed inset-0 z-[120] bg-black/90 flex flex-col items-center justify-center p-4"
      onPointerDown={(e) => {
        backdropPressRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (backdropPressRef.current && e.target === e.currentTarget) {
          onClose()
        }
        backdropPressRef.current = false
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.97 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        className="relative max-w-5xl w-full flex flex-col items-center gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between text-white font-karla text-sm">
          <span>
            {post.postedByName} · {currentIndex + 1} / {post.media.length}
          </span>
          <div className="flex items-center gap-3">
            {activeMedia?.fullUrl && (
              <button
                type="button"
                disabled={savingMedia}
                onClick={() => onSaveOrShare(activeMedia)}
                className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full bg-white/15 hover:bg-white/25 transition-colors cursor-pointer disabled:opacity-60"
              >
                <Share className="w-3.5 h-3.5" strokeWidth={1.75} />
                <span>{savingMedia ? 'Preparing…' : 'Save / Share'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-white/15 transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-5 h-5" strokeWidth={1.75} />
            </button>
          </div>
        </div>

        {/* Embla carousel viewport */}
        <div ref={emblaRef} className="w-full overflow-hidden">
          <div className="flex items-start">
            {post.media.map((m) => (
              <div
                key={m.id}
                className="min-w-0 flex-[0_0_100%] flex justify-center px-1 select-none"
              >
                <PhotoTagOverlay
                  media={m}
                  guestDirectory={guestDirectory}
                  onTagAdded={onTagAdded}
                  onTagRemoved={onTagRemoved}
                />
              </div>
            ))}
          </div>
        </div>

        {post.media.length > 1 && (
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => emblaApi?.scrollPrev()}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-white/15 text-white text-sm font-karla hover:bg-white/25 transition-colors cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" strokeWidth={1.75} />
              <span>Prev</span>
            </button>
            <button
              type="button"
              onClick={() => emblaApi?.scrollNext()}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-white/15 text-white text-sm font-karla hover:bg-white/25 transition-colors cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>
        )}
      </motion.div>
    </motion.div>
  )
}

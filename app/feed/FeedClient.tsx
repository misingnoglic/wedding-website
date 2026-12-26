'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import MuxPlayer from '@mux/mux-player-react'
import {
  ArrowUp,
  Bell,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Heart,
  ImagePlus,
  LayoutGrid,
  MessageCircle,
  Pencil,
  PenLine,
  Rows3,
  Trash2,
  X,
} from 'lucide-react'
import type {
  FeedMediaItem,
  FeedPostItem,
  FeedSort,
  FeedTagItem,
  GridMediaItem,
  GridSort,
  GuestDirectoryItem,
} from '@/lib/feedData'
import { eventLabel, WEDDING_EVENTS } from '@/lib/feedEvents'
import { useUploadManager } from '@/app/components/UploadManagerProvider'
import WhosInThisPanel from './WhosInThisPanel'
import LightboxModal from './LightboxModal'
import FeedFiltersBar, { EMPTY_FILTERS, hasActiveFilters, type FeedFilters } from './FeedFiltersBar'
import { MUX_PLAYER_BRAND_PROPS, MUX_PLAYER_CLEAN_STYLE } from './muxPlayerTheme'

interface PartyGuest {
  id: string
  name: string
}

interface FeedClientProps {
  initialPosts: FeedPostItem[]
  initialNextCursor: string | null
  pinnedPosts: FeedPostItem[]
  partyGuests: PartyGuest[]
  initialActiveGuestId: string | null
  isAdmin: boolean
  guestDirectory: GuestDirectoryItem[]
  initialUnreadCount?: number
}

const CABO_TIMEZONE = 'America/Mazatlan'

function formatDate(iso: string | null, timeZone?: string): string {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(iso))
  } catch {
    return ''
  }
}

function formatTime(iso: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(iso))
  } catch {
    return ''
  }
}

function caboDayKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: CABO_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

function formatTakenRange(media: FeedMediaItem[]): string | null {
  const dates = media
    .map((m) => (m.takenAt ? new Date(m.takenAt) : null))
    .filter((d): d is Date => Boolean(d && !Number.isNaN(d.getTime())))
  if (dates.length === 0) return null

  let minDate = dates[0]
  let maxDate = dates[0]
  for (const d of dates) {
    if (d.getTime() < minDate.getTime()) minDate = d
    if (d.getTime() > maxDate.getTime()) maxDate = d
  }

  if (maxDate.getTime() - minDate.getTime() < 60_000) {
    return `${formatDate(minDate.toISOString(), CABO_TIMEZONE)} (Cabo)`
  }

  if (caboDayKey(minDate) === caboDayKey(maxDate)) {
    return `${formatDate(minDate.toISOString(), CABO_TIMEZONE)} – ${formatTime(maxDate.toISOString(), CABO_TIMEZONE)} (Cabo)`
  }

  return `${formatDate(minDate.toISOString(), CABO_TIMEZONE)} – ${formatDate(maxDate.toISOString(), CABO_TIMEZONE)} (Cabo)`
}

function pauseOtherVideos(activeEl: EventTarget | null) {
  if (typeof document === 'undefined') return
  document.querySelectorAll('mux-player').forEach((el) => {
    if (el !== activeEl && typeof (el as unknown as HTMLMediaElement).pause === 'function') {
      ; (el as unknown as HTMLMediaElement).pause()
    }
  })
}

// Each preview decodes the full-size original, so hundreds at once can run the tab out of memory.
const MAX_DRAFT_PREVIEWS = 100

export default function FeedClient({
  initialPosts,
  initialNextCursor,
  pinnedPosts,
  partyGuests,
  initialActiveGuestId,
  guestDirectory,
  initialUnreadCount = 0,
}: FeedClientProps) {
  const {
    draftItems,
    isPublishingDraft,
    originalQuality,
    setOriginalQuality,
    addDraftFiles,
    removeDraftItem,
    clearDraft,
    publishDraft,
  } = useUploadManager()

  const [posts, setPosts] = useState<FeedPostItem[]>(initialPosts)
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor)
  const [loadingMore, setLoadingMore] = useState(false)
  const [filters, setFilters] = useState<FeedFilters>(EMPTY_FILTERS)
  const [feedSort, setFeedSort] = useState<FeedSort>('posted_desc')
  const [gridSort, setGridSort] = useState<GridSort>('posted_desc')
  const [filtering, setFiltering] = useState(false)
  const filterRequestIdRef = useRef(0)
  const gridRequestIdRef = useRef(0)
  const pausePollingRef = useRef(false)
  const feedDirtyRef = useRef(false)
  const gridDirtyRef = useRef(true)
  const [gridItems, setGridItems] = useState<GridMediaItem[]>([])
  const [gridNextCursor, setGridNextCursor] = useState<string | null>(null)
  const [gridTotalCount, setGridTotalCount] = useState<number | null>(null)
  const [loadingGridMore, setLoadingGridMore] = useState(false)
  const [viewMode, setViewMode] = useState<'feed' | 'grid'>('feed')
  const [activeGuestId, setActiveGuestId] = useState<string | null>(initialActiveGuestId)
  const [showGuestSwitcher, setShowGuestSwitcher] = useState(false)
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount)

  useEffect(() => {
    let cancelled = false
    async function refreshUnreadCount() {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      try {
        const res = await fetch('/api/feed/notifications/unread-count', { cache: 'no-store' })
        if (!res.ok || cancelled) return
        const data = (await res.json()) as { unreadCount?: number }
        if (typeof data.unreadCount === 'number' && !cancelled) {
          setUnreadCount(data.unreadCount)
        }
      } catch {}
    }

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshUnreadCount()
      }
    }

    window.addEventListener('focus', onVisibilityOrFocus)
    document.addEventListener('visibilitychange', onVisibilityOrFocus)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onVisibilityOrFocus)
      document.removeEventListener('visibilitychange', onVisibilityOrFocus)
    }
  }, [activeGuestId])

  // Composer state
  const [caption, setCaption] = useState('')
  const [selectedEvent, setSelectedEvent] = useState<string>('AUTO')
  const [showEventPicker, setShowEventPicker] = useState(false)
  const [textComposerOpen, setTextComposerOpen] = useState(false)
  const [submittingText, setSubmittingText] = useState(false)
  const [textError, setTextError] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const cameraInputRef = useRef<HTMLInputElement>(null)

  // Lightbox state
  const [lightbox, setLightbox] = useState<{
    post: FeedPostItem
    mediaIndex: number
    itemPosters?: string[]
  } | null>(null)
  const [savingMedia, setSavingMedia] = useState(false)
  const [recentUploadMediaIds, setRecentUploadMediaIds] = useState<string[]>([])
  const [dismissedTagPrompt, setDismissedTagPrompt] = useState(false)
  const [pendingNewPosts, setPendingNewPosts] = useState<FeedPostItem[]>([])
  const latestPostAtRef = useRef<string>(
    initialPosts[0]?.createdAt ?? new Date().toISOString()
  )
  const knownPostIdsRef = useRef<Set<string>>(new Set(initialPosts.map((p) => p.id)))
  const lightboxOpenRef = useRef(false)

  // Inline post caption/note editing
  const [editingPostId, setEditingPostId] = useState<string | null>(null)
  const [editCaptionDraft, setEditCaptionDraft] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  // Per-post comment drafts
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({})
  const [submittingComment, setSubmittingComment] = useState<Record<string, boolean>>({})
  const [likeInFlight, setLikeInFlight] = useState<Record<string, boolean>>({})
  const [expandedPostIds, setExpandedPostIds] = useState<Record<string, boolean>>({})

  function toggleExpandPost(postId: string) {
    setExpandedPostIds((prev) => ({ ...prev, [postId]: !prev[postId] }))
  }
  const [expandedLikes, setExpandedLikes] = useState<Record<string, boolean>>({})

  // Poll Mux video status with gentle backoff while any visible video is still preparing
  const preparingVideoKey = posts
    .flatMap((p) => p.media)
    .filter((m) => m.kind === 'video' && m.muxStatus === 'preparing')
    .map((m) => m.id)
    .join(',')

  useEffect(() => {
    if (!preparingVideoKey) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let attempts = 0
    const startedAt = Date.now()
    const MAX_POLL_MS = 5 * 60 * 1000

    function nextDelayMs() {
      if (attempts <= 3) return 3000
      if (attempts <= 8) return 5000
      if (attempts <= 16) return 8000
      return 12000
    }

    function scheduleNext() {
      if (cancelled || Date.now() - startedAt >= MAX_POLL_MS) return
      timer = setTimeout(checkVideoStatus, nextDelayMs())
    }

    async function checkVideoStatus() {
      if (cancelled || Date.now() - startedAt >= MAX_POLL_MS) return
      if (document.visibilityState !== 'visible') {
        scheduleNext()
        return
      }
      attempts += 1
      try {
        const res = await fetch(
          `/api/feed/video-status?ids=${encodeURIComponent(preparingVideoKey)}`
        )
        if (!res.ok || cancelled) {
          scheduleNext()
          return
        }
        const data = (await res.json()) as {
          videos?: Array<{
            id: string
            muxStatus: string | null
            muxPlaybackId: string | null
            muxPlaybackToken: string | null
            muxThumbToken: string | null
            thumbUrl: string | null
            displayUrl: string | null
            durationSec: number | null
            width: number | null
            height: number | null
          }>
        }
        const byId = new Map((data.videos ?? []).map((v) => [v.id, v]))
        const hasChanges = (data.videos ?? []).some((v) => v.muxStatus !== 'preparing')
        if (hasChanges && !cancelled) {
          const applyUpdates = (p: FeedPostItem): FeedPostItem => ({
            ...p,
            media: p.media.map((m) => {
              const upd = byId.get(m.id)
              return upd ? { ...m, ...upd } : m
            }),
          })
          setPosts((prev) => prev.map(applyUpdates))
          setLightbox((prev) => (prev ? { ...prev, post: applyUpdates(prev.post) } : null))
        }
      } catch { }
      scheduleNext()
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !cancelled && Date.now() - startedAt < MAX_POLL_MS) {
        if (timer) clearTimeout(timer)
        checkVideoStatus()
      }
    }

    document.addEventListener('visibilitychange', onVisibility)
    checkVideoStatus()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [preparingVideoKey])

  // Refresh a post's faces/tags when opening the lightbox on a freshly uploaded photo
  // whose client state still has faces: [] from before background face detection finished.
  const lightboxPostId = lightbox && !lightbox.itemPosters ? lightbox.post.id : null
  const lightboxNeedsFaces = Boolean(
    lightbox?.post.media.some((m) => m.kind !== 'video' && m.faces.length === 0)
  )
  useEffect(() => {
    if (!lightboxPostId || !lightboxNeedsFaces) return
    let cancelled = false

    async function refreshLightboxPost() {
      try {
        const res = await fetch(`/api/feed/posts?postId=${encodeURIComponent(lightboxPostId!)}`, {
          cache: 'no-store',
        })
        if (!res.ok || cancelled) return
        const data = (await res.json()) as { posts?: FeedPostItem[] }
        const fresh = data.posts?.[0]
        if (!fresh || cancelled) return
        setPosts((prev) => prev.map((p) => (p.id === fresh.id ? fresh : p)))
        setLightbox((prev) => (prev && prev.post.id === fresh.id ? { ...prev, post: fresh } : prev))
      } catch { }
    }

    refreshLightboxPost()
    return () => {
      cancelled = true
    }
  }, [lightboxPostId, lightboxNeedsFaces])

  // Keep refs synced for visibility-aware live-feed polling
  useEffect(() => {
    lightboxOpenRef.current = Boolean(lightbox)
  }, [lightbox])

  useEffect(() => {
    pausePollingRef.current =
      hasActiveFilters(filters) || feedSort !== 'posted_desc' || viewMode === 'grid'
  }, [filters, feedSort, viewMode])

  useEffect(() => {
    const ids = new Set<string>()
    let newestMs = Date.parse(latestPostAtRef.current) || 0
    let newestIso = latestPostAtRef.current
    for (const p of [...pendingNewPosts, ...posts]) {
      ids.add(p.id)
      const ms = Date.parse(p.createdAt)
      if (!Number.isNaN(ms) && ms > newestMs) {
        newestMs = ms
        newestIso = p.createdAt
      }
    }
    knownPostIdsRef.current = ids
    latestPostAtRef.current = newestIso
  }, [posts, pendingNewPosts])

  // Live-feed polling: every 5s while active & visible (eases to 12s after 3m idle,
  // pauses completely while tab is hidden, and checks immediately on tab return/focus).
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let inFlight = false
    let lastPollAt = 0
    let lastInteractionAt = Date.now()

    const markActive = () => {
      lastInteractionAt = Date.now()
    }

    const scheduleNext = () => {
      if (cancelled || document.visibilityState !== 'visible') return
      if (timer) clearTimeout(timer)
      const isIdle = Date.now() - lastInteractionAt > 3 * 60 * 1000
      timer = setTimeout(pollNow, isIdle ? 12000 : 5000)
    }

    async function pollNow() {
      if (cancelled || document.visibilityState !== 'visible' || inFlight) return
      if (pausePollingRef.current) {
        scheduleNext()
        return
      }
      const now = Date.now()
      if (now - lastPollAt < 2000) {
        scheduleNext()
        return
      }
      inFlight = true
      lastPollAt = now
      try {
        const since = latestPostAtRef.current
        const res = await fetch(`/api/feed/posts?since=${encodeURIComponent(since)}`, {
          cache: 'no-store',
        })
        if (res.ok && !cancelled) {
          const data = (await res.json()) as { posts?: FeedPostItem[] }
          const fresh = (data.posts ?? []).filter((p) => !knownPostIdsRef.current.has(p.id))
          if (fresh.length > 0) {
            if (window.scrollY < 140 && !lightboxOpenRef.current) {
              setPosts((prev) => {
                const seen = new Set(prev.map((p) => p.id))
                const unique = fresh.filter((p) => !seen.has(p.id))
                return unique.length > 0 ? [...unique, ...prev] : prev
              })
            } else {
              setPendingNewPosts((prev) => {
                const seen = new Set(prev.map((p) => p.id))
                const unique = fresh.filter((p) => !seen.has(p.id))
                return unique.length > 0 ? [...unique, ...prev] : prev
              })
            }
          }
        }
      } catch {
        // Ignore transient offline/roaming errors; next tick will retry
      } finally {
        inFlight = false
        scheduleNext()
      }
    }

    const handleVisibilityOrFocus = () => {
      markActive()
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer)
        pollNow()
      } else if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    window.addEventListener('pointerdown', markActive, { passive: true })
    window.addEventListener('keydown', markActive, { passive: true })
    window.addEventListener('scroll', markActive, { passive: true })
    window.addEventListener('focus', handleVisibilityOrFocus)
    document.addEventListener('visibilitychange', handleVisibilityOrFocus)

    scheduleNext()

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      window.removeEventListener('pointerdown', markActive)
      window.removeEventListener('keydown', markActive)
      window.removeEventListener('scroll', markActive)
      window.removeEventListener('focus', handleVisibilityOrFocus)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
    }
  }, [])

  function flushPendingNewPosts() {
    if (pendingNewPosts.length === 0) return
    const toPrepend = pendingNewPosts
    setPendingNewPosts([])
    setPosts((prev) => {
      const seen = new Set(prev.map((p) => p.id))
      const unique = toPrepend.filter((p) => !seen.has(p.id))
      return unique.length > 0 ? [...unique, ...prev] : prev
    })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const activeGuest = partyGuests.find((g) => g.id === activeGuestId) ?? partyGuests[0] ?? null
  const needsGuestChoice = partyGuests.length > 1 && !activeGuestId
  const uploadingDraftCount = draftItems.filter(
    (i) => i.status === 'queued' || i.status === 'preparing' || i.status === 'uploading'
  ).length
  const readyDraftCount = draftItems.filter((i) => i.status === 'ready').length
  const duplicateDraftCount = draftItems.filter((i) => i.status === 'duplicate').length
  const failedDraftItems = draftItems.filter((i) => i.status === 'error')
  const showDraftPreviews = draftItems.length <= MAX_DRAFT_PREVIEWS

  async function selectPostingGuest(guestId: string) {
    const previousGuestId = activeGuestId
    setActiveGuestId(guestId)
    setShowGuestSwitcher(false)
    try {
      const res = await fetch('/api/feed/posting-as', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ guestId }),
      })
      if (!res.ok) {
        setActiveGuestId(previousGuestId)
      } else {
        fetch('/api/feed/notifications/unread-count', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .then((d: { unreadCount?: number } | null) => {
            if (typeof d?.unreadCount === 'number') {
              setUnreadCount(d.unreadCount)
            }
          })
          .catch(() => {})
      }
    } catch {
      setActiveGuestId(previousGuestId)
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const list = e.target.files ? Array.from(e.target.files) : []
    if (list.length > 0) {
      addDraftFiles(list)
    }
    e.target.value = ''
  }

  async function handleSubmitUpload(e: React.FormEvent) {
    e.preventDefault()
    if (!activeGuest || isPublishingDraft || submittingText) return

    const captionToSend = caption
    const eventToSend = selectedEvent === 'AUTO' ? null : selectedEvent

    // Text-only post (no photos/videos attached)
    if (draftItems.length === 0) {
      const trimmed = captionToSend.trim()
      if (!trimmed) return
      setSubmittingText(true)
      setTextError(null)
      try {
        const res = await fetch('/api/feed/posts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            caption: trimmed,
            event: eventToSend,
            postedByGuestId: activeGuest.id,
            media: [],
          }),
        })
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null
          setTextError(data?.error || 'Could not publish your note. Please try again.')
          return
        }
        const data = (await res.json()) as { post?: FeedPostItem | null }
        if (data.post) {
          setPosts((prev) => [data.post!, ...prev.filter((p) => p.id !== data.post!.id)])
        }
        setCaption('')
        setSelectedEvent('AUTO')
        setShowEventPicker(false)
        setTextComposerOpen(false)
      } catch {
        setTextError('Network error — please try again.')
      } finally {
        setSubmittingText(false)
      }
      return
    }

    const ok = await publishDraft({
      caption: captionToSend,
      event: eventToSend,
      postedByGuestId: activeGuest.id,
      onPostCreated: (newPost, mediaIds) => {
        setPosts((prev) => [newPost, ...prev.filter((p) => p.id !== newPost.id)])
        gridDirtyRef.current = true
        setRecentUploadMediaIds(mediaIds)
        setDismissedTagPrompt(false)
      },
    })
    if (ok) {
      setCaption('')
      setSelectedEvent('AUTO')
      setShowEventPicker(false)
      setTextComposerOpen(false)
    }
  }

  async function handleToggleLike(postId: string) {
    if (likeInFlight[postId]) return
    const target = posts.find((p) => p.id === postId)
    if (!target) return

    const prevLiked = target.likedByMe
    const prevCount = target.likeCount
    const prevLikedBy = target.likedBy ?? []
    const nextLiked = !prevLiked
    const nextLikedBy = activeGuest
      ? nextLiked
        ? [
          { id: activeGuest.id, name: activeGuest.name },
          ...prevLikedBy.filter((g) => g.id !== activeGuest.id),
        ]
        : prevLikedBy.filter((g) => g.id !== activeGuest.id)
      : prevLikedBy

    setLikeInFlight((prev) => ({ ...prev, [postId]: true }))
    setPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
            ...p,
            likedByMe: nextLiked,
            likeCount: nextLiked ? prevCount + 1 : Math.max(0, prevCount - 1),
            likedBy: nextLikedBy,
          }
          : p
      )
    )
    try {
      const res = await fetch(`/api/feed/posts/${postId}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liked: nextLiked }),
      })
      if (res.ok) {
        const data = (await res.json()) as { liked: boolean; likeCount: number }
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId ? { ...p, likedByMe: data.liked, likeCount: data.likeCount } : p
          )
        )
      } else {
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId
              ? { ...p, likedByMe: prevLiked, likeCount: prevCount, likedBy: prevLikedBy }
              : p
          )
        )
      }
    } catch {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, likedByMe: prevLiked, likeCount: prevCount, likedBy: prevLikedBy }
            : p
        )
      )
    } finally {
      setLikeInFlight((prev) => ({ ...prev, [postId]: false }))
    }
  }

  async function handleAddComment(postId: string, e: React.FormEvent) {
    e.preventDefault()
    const body = (commentDrafts[postId] ?? '').trim()
    if (!body || submittingComment[postId]) return

    setSubmittingComment((prev) => ({ ...prev, [postId]: true }))
    try {
      const res = await fetch(`/api/feed/posts/${postId}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body }),
      })
      if (res.ok) {
        const data = (await res.json()) as {
          comment: FeedPostItem['comments'][number]
        }
        setPosts((prev) =>
          prev.map((p) =>
            p.id === postId ? { ...p, comments: [...p.comments, data.comment] } : p
          )
        )
        setCommentDrafts((prev) => ({ ...prev, [postId]: '' }))
      }
    } finally {
      setSubmittingComment((prev) => ({ ...prev, [postId]: false }))
    }
  }

  async function handleDeleteComment(postId: string, commentId: string) {
    const res = await fetch(`/api/feed/comments/${commentId}`, { method: 'DELETE' })
    if (res.ok) {
      setPosts((prev) =>
        prev.map((p) =>
          p.id === postId
            ? { ...p, comments: p.comments.filter((c) => c.id !== commentId) }
            : p
        )
      )
    }
  }

  async function handleSavePostEdit(post: FeedPostItem) {
    if (savingEdit) return
    const trimmed = editCaptionDraft.trim()
    if (post.media.length === 0 && !trimmed) {
      setEditError('A text note cannot be empty.')
      return
    }
    setSavingEdit(true)
    setEditError(null)
    try {
      const res = await fetch(`/api/feed/posts/${post.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caption: trimmed || null }),
      })
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null
        setEditError(err?.error || 'Could not save changes.')
        return
      }
      const data = (await res.json()) as { post?: { id: string; caption: string | null } }
      const nextCaption = data.post ? data.post.caption : trimmed || null
      setPosts((prev) =>
        prev.map((p) => (p.id === post.id ? { ...p, caption: nextCaption } : p))
      )
      setLightbox((prev) =>
        prev && prev.post.id === post.id
          ? { ...prev, post: { ...prev.post, caption: nextCaption } }
          : prev
      )
      setEditingPostId(null)
      setEditCaptionDraft('')
    } catch {
      setEditError('Network error — please try again.')
    } finally {
      setSavingEdit(false)
    }
  }

  async function handleSaveOrShareMedia(media: FeedMediaItem) {
    if (!media.fullUrl || savingMedia) return
    const url = media.fullUrl
    const ext = media.kind === 'video' ? 'mp4' : 'jpg'
    const filename = `arya-christa-wedding-${media.id}.${ext}`

    const triggerDownload = () => {
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.rel = 'noopener'
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
    }

    // Use native Web Share with File when supported (lets iOS Safari/PWA save straight to Photos)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
      setSavingMedia(true)
      try {
        const res = await fetch(url)
        if (res.ok) {
          const blob = await res.blob()
          const file = new File([blob], filename, {
            type: blob.type || (media.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
          })
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file] })
            return
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return
        }
      } finally {
        setSavingMedia(false)
      }
    }

    triggerDownload()
  }

  async function handleDeletePost(postId: string) {
    if (!window.confirm('Delete this post and its photos?')) return
    const res = await fetch(`/api/feed/posts/${postId}`, { method: 'DELETE' })
    if (res.ok) {
      setPosts((prev) => prev.filter((p) => p.id !== postId))
      if (lightbox?.post.id === postId) setLightbox(null)
    }
  }

  function buildFilterQuery(
    f: FeedFilters,
    sort?: string | null,
    cursor?: string | null
  ): string {
    const qs = new URLSearchParams()
    if (f.event && f.event !== 'ALL') qs.set('event', f.event)
    if (f.kind !== 'all') qs.set('kind', f.kind)
    if (f.takenByGuestId) qs.set('takenBy', f.takenByGuestId)
    if (f.taggedGuestIds.length > 0) {
      qs.set('tagged', f.taggedGuestIds.join(','))
      if (f.taggedGuestIds.length > 1 && f.peopleMatch === 'all') qs.set('match', 'all')
      if (f.clearFacesOnly) qs.set('clear', '1')
    }
    if (sort && sort !== 'posted_desc') qs.set('sort', sort)
    if (cursor) qs.set('cursor', cursor)
    return qs.toString()
  }

  async function fetchFeed(nextFilters: FeedFilters, nextSort: FeedSort) {
    const requestId = ++filterRequestIdRef.current
    feedDirtyRef.current = false
    setFiltering(true)
    try {
      const qs = buildFilterQuery(nextFilters, nextSort)
      const res = await fetch(`/api/feed/posts${qs ? `?${qs}` : ''}`, { cache: 'no-store' })
      if (res.ok && requestId === filterRequestIdRef.current) {
        const data = (await res.json()) as { posts: FeedPostItem[]; nextCursor: string | null }
        setPosts(data.posts)
        setNextCursor(data.nextCursor)
      }
    } finally {
      if (requestId === filterRequestIdRef.current) {
        setFiltering(false)
      }
    }
  }

  async function fetchGrid(nextFilters: FeedFilters, nextSort: GridSort) {
    const requestId = ++gridRequestIdRef.current
    gridDirtyRef.current = false
    setFiltering(true)
    try {
      const qs = buildFilterQuery(nextFilters, nextSort)
      const res = await fetch(`/api/feed/media${qs ? `?${qs}` : ''}`, { cache: 'no-store' })
      if (res.ok && requestId === gridRequestIdRef.current) {
        const data = (await res.json()) as {
          items: GridMediaItem[]
          nextCursor: string | null
          totalCount: number
        }
        setGridItems(data.items)
        setGridNextCursor(data.nextCursor)
        setGridTotalCount(data.totalCount)
      }
    } finally {
      if (requestId === gridRequestIdRef.current) {
        setFiltering(false)
      }
    }
  }

  function handleViewModeChange(nextMode: 'feed' | 'grid') {
    if (nextMode === viewMode) return
    setViewMode(nextMode)
    if (nextMode === 'grid' && gridDirtyRef.current) {
      fetchGrid(filters, gridSort)
    } else if (nextMode === 'feed' && feedDirtyRef.current) {
      fetchFeed(filters, feedSort)
    }
  }

  async function handleFilterChange(next: FeedFilters) {
    // These pick out single photos, which the feed would bury inside whole posts
    const narrowedPeople =
      next.taggedGuestIds.length > filters.taggedGuestIds.length ||
      (next.peopleMatch === 'all' && filters.peopleMatch !== 'all') ||
      (next.clearFacesOnly && !filters.clearFacesOnly)
    const targetMode: 'feed' | 'grid' = narrowedPeople ? 'grid' : viewMode
    if (targetMode !== viewMode) {
      setViewMode(targetMode)
    }
    setFilters(next)
    setPendingNewPosts([])
    if (targetMode === 'grid') {
      feedDirtyRef.current = true
      await fetchGrid(next, gridSort)
    } else {
      gridDirtyRef.current = true
      await fetchFeed(next, feedSort)
    }
  }

  async function handleFeedSortChange(nextSort: FeedSort) {
    setFeedSort(nextSort)
    setPendingNewPosts([])
    await fetchFeed(filters, nextSort)
  }

  async function handleGridSortChange(nextSort: GridSort) {
    setGridSort(nextSort)
    await fetchGrid(filters, nextSort)
  }

  async function handleLoadMore() {
    if (!nextCursor || loadingMore) return
    setLoadingMore(true)
    try {
      const qs = buildFilterQuery(filters, feedSort, nextCursor)
      const res = await fetch(`/api/feed/posts?${qs}`)
      if (res.ok) {
        const data = (await res.json()) as { posts: FeedPostItem[]; nextCursor: string | null }
        setPosts((prev) => {
          const seen = new Set(prev.map((p) => p.id))
          return [...prev, ...data.posts.filter((p) => !seen.has(p.id))]
        })
        setNextCursor(data.nextCursor)
      }
    } finally {
      setLoadingMore(false)
    }
  }

  async function handleLoadMoreGrid() {
    if (!gridNextCursor || loadingGridMore) return
    setLoadingGridMore(true)
    try {
      const qs = buildFilterQuery(filters, gridSort, gridNextCursor)
      const res = await fetch(`/api/feed/media?${qs}`)
      if (res.ok) {
        const data = (await res.json()) as {
          items: GridMediaItem[]
          nextCursor: string | null
          totalCount: number
        }
        setGridItems((prev) => {
          const seen = new Set(prev.map((i) => i.media.id))
          return [...prev, ...data.items.filter((i) => !seen.has(i.media.id))]
        })
        setGridNextCursor(data.nextCursor)
        setGridTotalCount(data.totalCount)
      }
    } finally {
      setLoadingGridMore(false)
    }
  }

  const loadMoreSentinelRef = useRef<HTMLDivElement>(null)
  const loadMoreCallbackRef = useRef<() => void>(() => {})
  useEffect(() => {
    loadMoreCallbackRef.current = viewMode === 'grid' ? handleLoadMoreGrid : handleLoadMore
  })

  const hasMoreItems = viewMode === 'grid' ? Boolean(gridNextCursor) : Boolean(nextCursor)
  const isLoadingMore = viewMode === 'grid' ? loadingGridMore : loadingMore

  useEffect(() => {
    if (!hasMoreItems || isLoadingMore || filtering) return
    const el = loadMoreSentinelRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreCallbackRef.current()
        }
      },
      { rootMargin: '400px 0px' }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [hasMoreItems, isLoadingMore, filtering, viewMode, gridNextCursor, nextCursor])

  function openGridLightbox(index: number) {
    const clicked = gridItems[index]
    if (!clicked) return
    const syntheticPost: FeedPostItem = {
      id: `grid-${clicked.media.id}`,
      postedByGuestId: '',
      postedByName: clicked.postedByName,
      postedByProfileUrl: null,
      caption: clicked.postCaption,
      event: clicked.postEvent,
      isProfessional: false,
      photographerCredit: null,
      pinnedAt: null,
      createdAt: clicked.postCreatedAt,
      canEdit: false,
      likeCount: 0,
      likedByMe: false,
      likedBy: [],
      media: gridItems.map((g) => g.media),
      comments: [],
    }
    setLightbox({
      post: syntheticPost,
      mediaIndex: index,
      itemPosters: gridItems.map((g) => g.postedByName),
    })
  }

  function handleTagAdded(mediaId: string, tag: FeedTagItem) {
    const updateMedia = (m: FeedMediaItem): FeedMediaItem =>
      m.id === mediaId
        ? {
            ...m,
            tags: [
              ...m.tags.filter(
                (t) => t.guestId !== tag.guestId && (!tag.faceId || t.faceId !== tag.faceId)
              ),
              tag,
            ],
          }
        : m
    const updatePost = (p: FeedPostItem): FeedPostItem => ({
      ...p,
      media: p.media.map(updateMedia),
    })
    setPosts((prev) => prev.map(updatePost))
    setGridItems((prev) =>
      prev.map((item) => {
        if (item.media.id !== mediaId) return item
        const updated = updateMedia(item.media)
        return {
          ...item,
          media: updated,
          peopleCount: Math.max(updated.faces.length, updated.tags.length),
        }
      })
    )
    setLightbox((prev) => (prev ? { ...prev, post: updatePost(prev.post) } : null))
  }

  function handleTagRemoved(mediaId: string, guestId: string) {
    const updateMedia = (m: FeedMediaItem): FeedMediaItem =>
      m.id === mediaId ? { ...m, tags: m.tags.filter((t) => t.guestId !== guestId) } : m
    const updatePost = (p: FeedPostItem): FeedPostItem => ({
      ...p,
      media: p.media.map(updateMedia),
    })
    setPosts((prev) => prev.map(updatePost))
    setGridItems((prev) =>
      prev.map((item) => {
        if (item.media.id !== mediaId) return item
        const updated = updateMedia(item.media)
        return {
          ...item,
          media: updated,
          peopleCount: Math.max(updated.faces.length, updated.tags.length),
        }
      })
    )
    setLightbox((prev) => (prev ? { ...prev, post: updatePost(prev.post) } : null))
  }

  // First-visit "Who's posting?" prompt for multi-guest parties
  if (needsGuestChoice) {
    return (
      <div className="bg-white/90 backdrop-blur-md rounded-2xl p-6 md:p-10 border border-zinc-200/80 shadow-sm max-w-md mx-auto text-center space-y-5">
        <div>
          <h2 className="text-2xl font-sans text-black">Who&apos;s posting?</h2>
          <p className="text-sm font-karla text-zinc-500 mt-1">
            Pick your name so your uploads, likes, and comments show up as you. You can switch anytime.
          </p>
        </div>
        <div className="space-y-2.5">
          {partyGuests.map((guest) => (
            <button
              key={guest.id}
              type="button"
              onClick={() => selectPostingGuest(guest.id)}
              className="w-full py-3 px-4 rounded-xl border border-zinc-200 hover:border-sage hover:bg-sage/5 font-karla text-base text-black transition-colors cursor-pointer"
            >
              {guest.name}
            </button>
          ))}
        </div>
      </div>
    )
  }

  // Keep guestDirectory referenced for Epic 5/7 tagger & filter extensions
  const totalKnownGuests = guestDirectory.length

  return (
    <div className="space-y-8" data-guest-count={totalKnownGuests}>
      {/* Top toolbar: Posting as + View toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 relative">
          {activeGuest && (
            <button
              type="button"
              onClick={() => partyGuests.length > 1 && setShowGuestSwitcher((v) => !v)}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-zinc-200 text-sm font-karla text-zinc-700 ${partyGuests.length > 1 ? 'hover:border-sage cursor-pointer' : ''
                }`}
            >
              <span className="w-2 h-2 rounded-full bg-sage" />
              Posting as <strong className="text-black">{activeGuest.name}</strong>
              {partyGuests.length > 1 && (
                <ChevronDown className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.75} />
              )}
            </button>
          )}
          {showGuestSwitcher && partyGuests.length > 1 && (
            <div className="absolute left-0 top-10 z-30 bg-white border border-zinc-200 rounded-xl shadow-lg py-1.5 min-w-48">
              {partyGuests.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => selectPostingGuest(g.id)}
                  className={`w-full text-left px-4 py-2 text-sm font-karla hover:bg-zinc-50 cursor-pointer ${g.id === activeGuest?.id ? 'text-sage font-semibold' : 'text-zinc-700'
                    }`}
                >
                  {g.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/feed/activity"
            aria-label={unreadCount > 0 ? `Activity (${unreadCount} unread)` : 'Activity'}
            className="relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-zinc-200 hover:border-sage text-xs font-karla text-zinc-700 hover:text-black transition-colors"
          >
            <Bell className="w-3.5 h-3.5" strokeWidth={1.75} />
            <span>Activity</span>
            {unreadCount > 0 && (
              <span className="inline-flex items-center justify-center min-w-[1.15rem] h-[1.15rem] px-1 rounded-full bg-sage text-white text-[10px] font-semibold leading-none">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </Link>

          <div className="inline-flex rounded-full bg-white border border-zinc-200 p-0.5 text-xs font-karla">
            <button
              type="button"
              onClick={() => handleViewModeChange('feed')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-colors cursor-pointer ${viewMode === 'feed' ? 'bg-black text-white' : 'text-zinc-600 hover:text-black'
                }`}
            >
              <Rows3 className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Feed</span>
            </button>
            <button
              type="button"
              onClick={() => handleViewModeChange('grid')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full transition-colors cursor-pointer ${viewMode === 'grid' ? 'bg-black text-white' : 'text-zinc-600 hover:text-black'
                }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" strokeWidth={1.75} />
              <span>Grid</span>
            </button>
          </div>
        </div>
      </div>

      {/* Upload composer */}
      <form onSubmit={handleSubmitUpload}>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          onChange={handleFileChange}
          className="hidden"
        />
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />

        {draftItems.length === 0 && !textComposerOpen ? (
          <div className="grid grid-cols-2 gap-2.5 sm:flex sm:items-stretch">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isPublishingDraft}
              className="col-span-2 sm:flex-1 inline-flex items-center justify-center gap-2 py-3.5 px-5 bg-black text-white rounded-xl font-karla text-sm font-medium hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-50 shadow-sm"
            >
              <ImagePlus className="w-4 h-4" strokeWidth={1.75} />
              <span>Share photos &amp; videos</span>
            </button>
            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={isPublishingDraft}
              className="inline-flex items-center justify-center gap-1.5 py-3.5 px-4 sm:px-5 bg-white/95 text-black border border-zinc-200 hover:border-sage rounded-xl font-karla text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 shadow-sm shrink-0"
            >
              <Camera className="w-4 h-4 text-zinc-600" strokeWidth={1.75} />
              <span>Take photo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTextComposerOpen(true)
                setTextError(null)
              }}
              disabled={isPublishingDraft}
              className="inline-flex items-center justify-center gap-1.5 py-3.5 px-4 sm:px-5 bg-white/95 text-black border border-zinc-200 hover:border-sage rounded-xl font-karla text-sm font-medium transition-colors cursor-pointer disabled:opacity-50 shadow-sm shrink-0"
            >
              <PenLine className="w-4 h-4 text-zinc-600" strokeWidth={1.75} />
              <span>Write a note</span>
            </button>
          </div>
        ) : (
          <div className="bg-white/90 backdrop-blur-md rounded-2xl p-5 md:p-6 border border-zinc-200/80 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-karla">
              <span className="text-black font-medium">
                {draftItems.length === 0
                  ? 'Write a note'
                  : (() => {
                    const vids = draftItems.filter((i) => i.kind === 'video').length
                    const pics = draftItems.length - vids
                    const noun =
                      vids > 0 && pics === 0
                        ? vids === 1
                          ? 'video'
                          : 'videos'
                        : pics > 0 && vids === 0
                          ? pics === 1
                            ? 'photo'
                            : 'photos'
                          : 'items'
                    const suffix =
                      uploadingDraftCount > 0
                        ? ` · ${readyDraftCount} ready, ${uploadingDraftCount} uploading…`
                        : readyDraftCount > 0
                          ? ' · ready to post'
                          : ''
                    return `${draftItems.length} ${noun}${suffix}`
                  })()}
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  disabled={isPublishingDraft || submittingText || draftItems.length >= 1000}
                  className="inline-flex items-center gap-1 text-xs text-sage font-medium hover:underline cursor-pointer disabled:opacity-50"
                >
                  <Camera className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Take photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isPublishingDraft || submittingText || draftItems.length >= 1000}
                  className="text-xs text-sage font-medium hover:underline cursor-pointer disabled:opacity-50"
                >
                  {draftItems.length === 0 ? '+ Add photos & videos' : '+ Add more'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearDraft()
                    setCaption('')
                    setTextComposerOpen(false)
                    setTextError(null)
                    setShowEventPicker(false)
                    setSelectedEvent('AUTO')
                  }}
                  disabled={isPublishingDraft || submittingText}
                  className="text-xs text-zinc-500 hover:text-black cursor-pointer disabled:opacity-50"
                >
                  {draftItems.length === 0 ? 'Cancel' : 'Clear'}
                </button>
              </div>
            </div>

            {/* Live thumbnail preview strip with per-item upload status */}
            {draftItems.length > 0 && showDraftPreviews && (
              <div className="flex gap-2.5 overflow-x-auto pb-1">
                {draftItems.map((item) => {
                  const isBusy =
                    item.status === 'queued' ||
                    item.status === 'preparing' ||
                    item.status === 'uploading'
                  return (
                    <div
                      key={item.clientId}
                      className="relative w-24 h-24 shrink-0 rounded-xl overflow-hidden bg-zinc-100 border border-zinc-200"
                      title={item.error ?? item.file.name}
                    >
                      {item.kind === 'video' ? (
                        <video
                          src={item.previewUrl}
                          muted
                          playsInline
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.previewUrl}
                          alt={item.file.name}
                          className="w-full h-full object-cover"
                        />
                      )}

                      {/* Remove item button */}
                      <button
                        type="button"
                        onClick={() => removeDraftItem(item.clientId)}
                        disabled={isPublishingDraft}
                        aria-label={`Remove ${item.file.name}`}
                        className="absolute top-1 right-1 z-20 w-5 h-5 rounded-full bg-black/70 hover:bg-black text-white flex items-center justify-center cursor-pointer disabled:opacity-40"
                      >
                        <X className="w-3 h-3" strokeWidth={2.25} />
                      </button>

                      {/* Video badge */}
                      {item.kind === 'video' && (
                        <span className="absolute top-1 left-1 z-10 px-1.5 py-0.5 rounded bg-black/65 text-white text-[9px] font-karla uppercase tracking-wider">
                          Video
                        </span>
                      )}

                      {/* Uploading overlay + progress bar */}
                      {isBusy && (
                        <div className="absolute inset-0 bg-black/35 flex flex-col items-center justify-center">
                          <span className="w-5 h-5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                          <div className="absolute bottom-0 inset-x-0 h-1 bg-white/30">
                            <div
                              className="h-full bg-white transition-all duration-200"
                              style={{ width: `${Math.max(10, item.progress)}%` }}
                            />
                          </div>
                        </div>
                      )}

                      {/* Ready checkmark */}
                      {item.status === 'ready' && (
                        <span
                          aria-label="Uploaded"
                          className="absolute bottom-1 right-1 w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow"
                        >
                          <Check className="w-3 h-3" strokeWidth={2.5} />
                        </span>
                      )}

                      {/* Duplicate badge */}
                      {item.status === 'duplicate' && (
                        <div className="absolute inset-0 bg-black/55 flex items-center justify-center px-1 text-center">
                          <span className="text-[10px] font-karla text-white font-medium">
                            Already posted
                          </span>
                        </div>
                      )}

                      {/* Error badge */}
                      {item.status === 'error' && (
                        <div className="absolute inset-0 bg-red-900/65 flex items-center justify-center px-1 text-center">
                          <span className="text-[10px] font-karla text-white font-medium">
                            Failed
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* Large selections: progress and failures as text, with no image previews */}
            {!showDraftPreviews && (
              <div className="space-y-2 font-karla text-xs text-zinc-500">
                <div className="h-1.5 rounded-full bg-zinc-100 overflow-hidden">
                  <div
                    className="h-full bg-sage"
                    style={{
                      width: `${((draftItems.length - uploadingDraftCount) / draftItems.length) * 100}%`,
                    }}
                  />
                </div>
                <p>
                  Previews are hidden for more than {MAX_DRAFT_PREVIEWS} items. Keep this page open
                  while they upload.
                  {duplicateDraftCount > 0 && ` ${duplicateDraftCount} already posted, skipping.`}
                </p>
                {failedDraftItems.length > 0 && (
                  <div className="text-red-600">
                    <p>{failedDraftItems.length} failed and won&apos;t be posted:</p>
                    <ul className="max-h-32 overflow-y-auto">
                      {failedDraftItems.map((item) => (
                        <li key={item.clientId}>
                          {item.file.name}: {item.error ?? 'Upload failed'}{' '}
                          <button
                            type="button"
                            onClick={() => removeDraftItem(item.clientId)}
                            disabled={isPublishingDraft}
                            className="underline cursor-pointer disabled:opacity-40"
                          >
                            Remove
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <textarea
              value={caption}
              onChange={(e) => {
                setCaption(e.target.value)
                if (textError) setTextError(null)
              }}
              placeholder={
                draftItems.length === 0
                  ? 'Share an update, toast, or memory...'
                  : 'Add an optional caption...'
              }
              rows={draftItems.length === 0 ? 3 : 2}
              autoFocus={draftItems.length === 0}
              maxLength={2000}
              className="w-full px-3.5 py-2.5 rounded-xl border border-zinc-200 focus:border-sage focus:outline-none font-karla text-sm text-black bg-white"
            />

            {textError && (
              <p className="text-xs font-karla text-red-600">{textError}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              {showEventPicker ? (
                <div className="flex items-center gap-2">
                  <label className="text-xs font-karla text-zinc-500" htmlFor="feed-event-select">
                    Event:
                  </label>
                  <select
                    id="feed-event-select"
                    value={selectedEvent}
                    onChange={(e) => setSelectedEvent(e.target.value)}
                    className="px-3 py-1.5 rounded-lg border border-zinc-200 bg-white font-karla text-xs text-black"
                  >
                    <option value="AUTO">Auto-detect from date</option>
                    {WEDDING_EVENTS.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedEvent('AUTO')
                      setShowEventPicker(false)
                    }}
                    className="text-xs text-zinc-400 hover:text-black cursor-pointer"
                    aria-label="Remove event override"
                  >
                    ✕
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowEventPicker(true)}
                  className="text-xs font-karla text-zinc-500 hover:text-black underline underline-offset-2 cursor-pointer"
                >
                  + Add an event
                </button>
              )}

              {draftItems.length > 0 && (
                <label className="inline-flex items-center gap-2 text-xs font-karla text-zinc-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={originalQuality}
                    onChange={(e) => setOriginalQuality(e.target.checked)}
                    className="accent-sage"
                  />
                  Original quality (slower on roaming data)
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={
                isPublishingDraft ||
                submittingText ||
                (draftItems.length === 0 && !caption.trim())
              }
              className="w-full py-3 bg-sage text-white rounded-xl font-karla font-medium hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-50"
            >
              {draftItems.length === 0
                ? submittingText
                  ? 'Posting…'
                  : 'Post note'
                : isPublishingDraft
                  ? uploadingDraftCount > 0
                    ? 'Finishing uploads…'
                    : 'Posting…'
                  : (() => {
                    const postable = draftItems.filter(
                      (i) => i.status !== 'duplicate' && i.status !== 'error'
                    )
                    const count = postable.length || draftItems.length
                    const vids = postable.filter((i) => i.kind === 'video').length
                    const pics = postable.length - vids
                    const noun =
                      vids > 0 && pics === 0
                        ? count === 1
                          ? 'video'
                          : 'videos'
                        : pics > 0 && vids === 0
                          ? count === 1
                            ? 'photo'
                            : 'photos'
                          : 'items'
                    return uploadingDraftCount > 0
                      ? `Post ${count} ${noun} (${uploadingDraftCount} uploading…)`
                      : `Post ${count} ${noun}`
                  })()}
            </button>
          </div>
        )}
      </form>

      {/* Floating new-posts pill when scrolled down */}
      {pendingNewPosts.length > 0 && (
        <div className="sticky top-4 z-30 flex justify-center pointer-events-none">
          <button
            type="button"
            onClick={flushPendingNewPosts}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-black text-white text-xs font-karla font-medium shadow-lg hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <ArrowUp className="w-3.5 h-3.5" strokeWidth={2} />
            <span>
              {pendingNewPosts.length} new {pendingNewPosts.length === 1 ? 'post' : 'posts'}
            </span>
          </button>
        </div>
      )}

      {/* Tag your photos (recent upload or up to 2 untagged faces from your photos on refresh) */}
      {!dismissedTagPrompt && (
        <WhosInThisPanel
          mediaIds={recentUploadMediaIds}
          guestDirectory={guestDirectory}
          onDismiss={() => {
            setRecentUploadMediaIds([])
            setDismissedTagPrompt(true)
          }}
        />
      )}

      {/* Filters, Search by person, Photos of me & Sort */}
      <FeedFiltersBar
        filters={filters}
        onChange={handleFilterChange}
        viewMode={viewMode}
        feedSort={feedSort}
        gridSort={gridSort}
        onFeedSortChange={handleFeedSortChange}
        onGridSortChange={handleGridSortChange}
        activeGuestId={activeGuest?.id ?? null}
        guestDirectory={guestDirectory}
        gridTotalCount={gridTotalCount}
      />

      {filtering && (
        <p className="text-center font-karla text-xs text-zinc-400">
          {viewMode === 'grid' ? 'Updating grid…' : 'Updating feed…'}
        </p>
      )}

      {/* Pinned posts row (up to 3) */}
      {pinnedPosts.length > 0 &&
        viewMode === 'feed' &&
        !hasActiveFilters(filters) &&
        feedSort === 'posted_desc' && (
        <div className="space-y-2.5">
          <p className="text-xs font-sans uppercase tracking-widest text-zinc-400">Pinned</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {pinnedPosts.map((pin) => {
              const cover = pin.media[0]?.thumbUrl ?? pin.media[0]?.displayUrl ?? null
              return (
                <button
                  key={pin.id}
                  type="button"
                  onClick={() => {
                    if (pin.media.length > 0) {
                      setLightbox({ post: pin, mediaIndex: 0 })
                    } else {
                      document
                        .getElementById(`post-${pin.id}`)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    }
                  }}
                  className="text-left bg-white/90 rounded-xl border border-zinc-200/80 overflow-hidden hover:border-sage transition-colors cursor-pointer flex items-center gap-3 p-2.5"
                >
                  {cover && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cover}
                      alt=""
                      className="w-14 h-14 rounded-lg object-cover shrink-0 bg-zinc-100"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="font-karla text-xs font-semibold text-black truncate">
                      {pin.postedByName}
                    </p>
                    <p className="font-karla text-xs text-zinc-600 line-clamp-2 mt-0.5">
                      {pin.caption || `${pin.media.length} photo${pin.media.length === 1 ? '' : 's'}`}
                    </p>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Grid or Feed content */}
      {viewMode === 'grid' ? (
        gridItems.length === 0 ? (
          filtering ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="aspect-square rounded-xl bg-zinc-100 animate-pulse"
                />
              ))}
            </div>
          ) : hasActiveFilters(filters) ? (
            <div className="text-center py-14 px-6 bg-white/70 rounded-2xl border border-zinc-200/70 space-y-3">
              <p className="font-sans text-xl text-black">No matching photos</p>
              <p className="font-karla text-sm text-zinc-500">
                Try removing a filter or searching for someone else.
              </p>
              <button
                type="button"
                onClick={() => handleFilterChange(EMPTY_FILTERS)}
                className="inline-flex items-center px-4 py-2 rounded-full bg-black text-white text-xs font-karla font-medium hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Clear filters
              </button>
            </div>
          ) : (
            <div className="text-center py-16 bg-white/70 rounded-2xl border border-zinc-200/70">
              <p className="font-sans text-xl text-black mb-1">No photos yet</p>
              <p className="font-karla text-sm text-zinc-500">
                Be the first to share a moment from the weekend!
              </p>
            </div>
          )
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {gridItems.map((item, idx) => {
              const { media } = item
              const showPeopleBadge =
                gridSort === 'people_desc' || gridSort === 'people_asc'
              return (
                <button
                  key={media.id}
                  type="button"
                  onClick={() => openGridLightbox(idx)}
                  className="aspect-square rounded-xl overflow-hidden bg-zinc-100 relative group cursor-pointer"
                >
                  {media.thumbUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={media.thumbUrl}
                      alt={item.postCaption || 'Wedding photo'}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs font-karla text-zinc-400">
                      Processing...
                    </div>
                  )}
                  {media.kind === 'video' && (
                    <span className="absolute top-1.5 right-1.5 px-2 py-0.5 rounded-full bg-black/65 text-white text-[10px] font-karla uppercase tracking-wider">
                      Video
                    </span>
                  )}
                  {showPeopleBadge ? (
                    <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-black/65 text-white text-[11px] font-karla">
                      {item.peopleCount} {item.peopleCount === 1 ? 'person' : 'people'}
                    </span>
                  ) : media.tags.length > 0 ? (
                    <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-black/60 text-white text-[11px] font-karla">
                      {media.tags.length} tagged
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        )
      ) : posts.length === 0 ? (
        hasActiveFilters(filters) ? (
          <div className="text-center py-14 px-6 bg-white/70 rounded-2xl border border-zinc-200/70 space-y-3">
            <p className="font-sans text-xl text-black">No matching posts</p>
            <p className="font-karla text-sm text-zinc-500">
              Try removing a filter or searching for someone else.
            </p>
            <button
              type="button"
              onClick={() => handleFilterChange(EMPTY_FILTERS)}
              className="inline-flex items-center px-4 py-2 rounded-full bg-black text-white text-xs font-karla font-medium hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              Clear filters
            </button>
          </div>
        ) : (
          <div className="text-center py-16 bg-white/70 rounded-2xl border border-zinc-200/70">
            <p className="font-sans text-xl text-black mb-1">No photos yet</p>
            <p className="font-karla text-sm text-zinc-500">
              Be the first to share a moment from the weekend!
            </p>
          </div>
        )
      ) : (
        <div className="space-y-6">
          {posts.map((post) => (
            <article
              key={post.id}
              id={`post-${post.id}`}
              className="bg-white/95 rounded-2xl border border-zinc-200/80 shadow-sm overflow-hidden"
            >
              {/* Post header */}
              <div className="flex items-center justify-between px-5 py-4">
                <div className="flex items-center gap-3 min-w-0">
                  {post.postedByProfileUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={post.postedByProfileUrl}
                      alt={post.postedByName}
                      className="w-9 h-9 rounded-full object-cover bg-zinc-100 shrink-0"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-sage/15 text-sage font-sans text-sm flex items-center justify-center shrink-0">
                      {post.postedByName.slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-karla font-semibold text-sm text-black">
                        {post.isProfessional && post.photographerCredit
                          ? post.photographerCredit
                          : post.postedByName}
                      </span>
                      {post.isProfessional && (
                        <span className="text-[11px] font-karla uppercase tracking-wider px-2 py-0.5 rounded-full bg-sage/15 text-sage">
                          Pro
                        </span>
                      )}
                      {post.event && (
                        <span className="text-[11px] font-karla px-2 py-0.5 rounded-full bg-zinc-100 text-zinc-600">
                          {eventLabel(post.event)}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-karla text-xs text-zinc-400">
                      <Link
                        href={`/feed/posts/${post.id}`}
                        className="hover:text-sage transition-colors"
                      >
                        Posted {formatDate(post.createdAt)}
                      </Link>
                      {(() => {
                        const takenRange = formatTakenRange(post.media)
                        if (!takenRange) return null
                        return (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Taken {takenRange}</span>
                          </>
                        )
                      })()}
                    </div>
                  </div>
                </div>

                {post.canEdit && (
                  <div className="flex items-center gap-3 shrink-0">
                    {editingPostId !== post.id && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPostId(post.id)
                          setEditCaptionDraft(post.caption ?? '')
                          setEditError(null)
                        }}
                        className="inline-flex items-center gap-1 text-xs font-karla text-zinc-400 hover:text-black transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" strokeWidth={1.75} />
                        <span>Edit</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeletePost(post.id)}
                      className="inline-flex items-center gap-1 text-xs font-karla text-zinc-400 hover:text-red-600 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                      <span>Delete</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Media grid */}
              {post.media.length > 0 && (() => {
                const isExpanded = Boolean(expandedPostIds[post.id])
                const visibleMedia = isExpanded ? post.media : post.media.slice(0, 6)
                const remaining = post.media.length - 6
                return (
                  <>
                    <div
                      className={
                        post.media.length === 1
                          ? 'grid grid-cols-1'
                          : post.media.length === 2
                            ? 'grid grid-cols-2 gap-0.5'
                            : 'grid grid-cols-2 sm:grid-cols-3 gap-0.5'
                      }
                    >
                      {visibleMedia.map((m, idx) => {
                        const showMoreOverlay = !isExpanded && idx === 5 && remaining > 0
                        const src = post.media.length === 1 ? m.displayUrl ?? m.thumbUrl : m.thumbUrl ?? m.displayUrl

                        // Inline playable video in feed cards
                        if (m.kind === 'video') {
                          if (m.muxStatus === 'ready' && m.muxPlaybackId) {
                            const isPortrait =
                              Boolean(m.width && m.height && m.height > m.width)
                            return (
                              <div
                                key={m.id}
                                className={`relative overflow-hidden bg-black ${post.media.length === 1
                                    ? 'w-full max-h-[34rem] flex items-center justify-center'
                                    : 'aspect-square flex items-center justify-center'
                                  }`}
                              >
                                <MuxPlayer
                                  {...MUX_PLAYER_BRAND_PROPS}
                                  playbackId={m.muxPlaybackId}
                                  tokens={
                                    m.muxPlaybackToken
                                      ? {
                                        playback: m.muxPlaybackToken,
                                        ...(m.muxThumbToken ? { thumbnail: m.muxThumbToken } : {}),
                                      }
                                      : undefined
                                  }
                                  poster={m.thumbUrl ?? undefined}
                                  streamType="on-demand"
                                  playsInline
                                  onPlay={(e) => pauseOtherVideos(e.currentTarget)}
                                  style={
                                    post.media.length === 1
                                      ? {
                                        ...MUX_PLAYER_CLEAN_STYLE,
                                        width: '100%',
                                        height: isPortrait ? 'min(75vh, 34rem)' : 'auto',
                                        maxHeight: '34rem',
                                        '--media-object-fit': 'contain',
                                      }
                                      : {
                                        ...MUX_PLAYER_CLEAN_STYLE,
                                        width: '100%',
                                        height: '100%',
                                        '--media-object-fit': 'cover',
                                      }
                                  }
                                />
                                <button
                                  type="button"
                                  onClick={() => setLightbox({ post, mediaIndex: idx })}
                                  className="absolute top-2.5 right-2.5 z-10 px-2.5 py-1 rounded-full bg-black/60 hover:bg-black/80 text-white text-[11px] font-karla cursor-pointer backdrop-blur-sm"
                                >
                                  Expand
                                </button>
                                {showMoreOverlay && (
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandPost(post.id)}
                                    aria-label={`Show ${remaining} more items`}
                                    className="absolute inset-0 z-20 bg-black/55 hover:bg-black/65 transition-colors flex items-center justify-center text-white font-sans text-2xl cursor-pointer"
                                  >
                                    +{remaining}
                                  </button>
                                )}
                              </div>
                            )
                          }
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                showMoreOverlay
                                  ? toggleExpandPost(post.id)
                                  : setLightbox({ post, mediaIndex: idx })
                              }
                              aria-label={showMoreOverlay ? `Show ${remaining} more items` : undefined}
                              className={`relative overflow-hidden bg-zinc-900 text-zinc-200 cursor-pointer flex flex-col items-center justify-center gap-2.5 px-4 text-center group ${post.media.length === 1 ? 'w-full h-72' : 'aspect-square'
                                }`}
                            >
                              {m.muxStatus === 'errored' ? (
                                <span className="text-xs font-karla text-zinc-300">
                                  Video could not be processed
                                </span>
                              ) : (
                                <>
                                  <span className="w-6 h-6 rounded-full border-2 border-white/30 border-t-white animate-spin" />
                                  <span className="text-xs font-karla text-zinc-200">
                                    Processing video…
                                  </span>
                                </>
                              )}
                              {showMoreOverlay && (
                                <div className="absolute inset-0 bg-black/55 group-hover:bg-black/65 transition-colors flex items-center justify-center text-white font-sans text-2xl">
                                  +{remaining}
                                </div>
                              )}
                            </button>
                          )
                        }

                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              showMoreOverlay
                                ? toggleExpandPost(post.id)
                                : setLightbox({ post, mediaIndex: idx })
                            }
                            aria-label={showMoreOverlay ? `Show ${remaining} more items` : undefined}
                            className={`relative overflow-hidden bg-zinc-100 cursor-pointer group ${post.media.length === 1 ? 'max-h-[34rem] flex items-center justify-center' : 'aspect-square'
                              }`}
                          >
                            {src ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={src}
                                alt={post.caption || 'Wedding photo'}
                                loading="lazy"
                                className={
                                  post.media.length === 1
                                    ? 'w-full max-h-[34rem] object-contain bg-zinc-50'
                                    : 'w-full h-full object-cover'
                                }
                              />
                            ) : (
                              <div className="w-full h-48 flex items-center justify-center text-xs font-karla text-zinc-400">
                                Processing...
                              </div>
                            )}
                            {showMoreOverlay && (
                              <div className="absolute inset-0 bg-black/55 group-hover:bg-black/65 transition-colors flex items-center justify-center text-white font-sans text-2xl">
                                +{remaining}
                              </div>
                            )}
                          </button>
                        )
                      })}
                    </div>
                    {isExpanded && remaining > 0 && (
                      <div className="border-t border-zinc-100 bg-zinc-50/60 flex justify-center">
                        <button
                          type="button"
                          onClick={() => toggleExpandPost(post.id)}
                          className="w-full py-2 inline-flex items-center justify-center gap-1 text-xs font-karla text-zinc-500 hover:text-black hover:bg-zinc-100/80 transition-colors cursor-pointer"
                        >
                          <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
                          <span>Show fewer</span>
                        </button>
                      </div>
                    )}
                  </>
                )
              })()}

              {/* Inline caption/note editor */}
              {editingPostId === post.id && (
                <div className="px-5 pb-2 pt-1 space-y-2">
                  <textarea
                    value={editCaptionDraft}
                    onChange={(e) => {
                      setEditCaptionDraft(e.target.value)
                      if (editError) setEditError(null)
                    }}
                    placeholder={
                      post.media.length === 0 ? 'Write your note...' : 'Add a caption...'
                    }
                    rows={post.media.length === 0 ? 3 : 2}
                    maxLength={2000}
                    autoFocus
                    className="w-full px-3 py-2 rounded-xl border border-sage focus:outline-none font-karla text-sm text-black bg-white"
                  />
                  {editError && (
                    <p className="text-xs font-karla text-red-600">{editError}</p>
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => handleSavePostEdit(post)}
                      className="px-3.5 py-1.5 rounded-lg bg-sage text-white text-xs font-karla font-medium hover:opacity-95 cursor-pointer disabled:opacity-50"
                    >
                      {savingEdit ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => {
                        setEditingPostId(null)
                        setEditCaptionDraft('')
                        setEditError(null)
                      }}
                      className="px-3 py-1.5 rounded-lg border border-zinc-200 text-xs font-karla text-zinc-600 hover:text-black cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {/* Text-only post body */}
              {editingPostId !== post.id && post.media.length === 0 && post.caption && (
                <div className="px-5 pb-2 pt-0.5">
                  <p
                    className={`font-karla text-zinc-900 whitespace-pre-wrap leading-relaxed ${post.caption.length <= 180 ? 'text-base sm:text-lg' : 'text-[15px]'
                      }`}
                  >
                    {post.caption}
                  </p>
                </div>
              )}

              {/* Caption, tags, actions, comments */}
              <div className="px-5 py-4 space-y-3">
                {editingPostId !== post.id && post.media.length > 0 && post.caption && (
                  <p className="font-karla text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
                    {post.caption}
                  </p>
                )}

                {/* Tagged people pills */}
                {(() => {
                  const uniqueNames = Array.from(
                    new Set(post.media.flatMap((m) => m.tags.map((t) => t.guestName)))
                  )
                  if (uniqueNames.length === 0) return null
                  return (
                    <div className="flex flex-wrap gap-1.5">
                      {uniqueNames.map((name) => (
                        <span
                          key={name}
                          className="text-xs font-karla px-2.5 py-0.5 rounded-full bg-sage/10 text-zinc-700"
                        >
                          {name}
                        </span>
                      ))}
                    </div>
                  )
                })()}

                {/* Like bar */}
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 border-t border-zinc-100">
                  <button
                    type="button"
                    onClick={() => handleToggleLike(post.id)}
                    aria-label={post.likedByMe ? 'Unlike post' : 'Like post'}
                    className={`inline-flex items-center gap-1.5 text-sm font-karla transition-colors cursor-pointer ${post.likedByMe ? 'text-rose-600 font-medium' : 'text-zinc-500 hover:text-black'
                      }`}
                  >
                    <Heart
                      className="w-4 h-4"
                      strokeWidth={1.75}
                      fill={post.likedByMe ? 'currentColor' : 'none'}
                    />
                    <span>{post.likedByMe ? 'Liked' : 'Like'}</span>
                  </button>
                  <span className="inline-flex items-center gap-1.5 text-xs font-karla text-zinc-400">
                    <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>
                      {post.comments.length} {post.comments.length === 1 ? 'comment' : 'comments'}
                    </span>
                  </span>
                </div>

                {/* Inline "Liked by ..." summary */}
                {post.likeCount > 0 && (() => {
                  const likers = post.likedBy ?? []
                  const isExpanded = Boolean(expandedLikes[post.id])
                  if (likers.length === 0) {
                    return (
                      <p className="text-xs font-karla text-zinc-500">
                        {post.likeCount} {post.likeCount === 1 ? 'like' : 'likes'}
                      </p>
                    )
                  }
                  const hiddenCount = likers.length - 2
                  return (
                    <p className="text-xs font-karla text-zinc-600 leading-relaxed">
                      Liked by{' '}
                      {isExpanded || likers.length <= 2 ? (
                        <>
                          {likers.map((g, i) => (
                            <span key={g.id}>
                              {i > 0 &&
                                (i === likers.length - 1
                                  ? likers.length === 2
                                    ? ' and '
                                    : ', and '
                                  : ', ')}
                              <span className="font-medium text-black">{g.name}</span>
                            </span>
                          ))}
                          {isExpanded && likers.length > 2 && (
                            <>
                              {' '}
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedLikes((prev) => ({ ...prev, [post.id]: false }))
                                }
                                className="text-zinc-400 hover:text-black underline underline-offset-2 cursor-pointer"
                              >
                                less
                              </button>
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <span className="font-medium text-black">{likers[0].name}</span>,{' '}
                          <span className="font-medium text-black">{likers[1].name}</span>, and{' '}
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLikes((prev) => ({ ...prev, [post.id]: true }))
                            }
                            className="font-medium text-black hover:underline underline-offset-2 cursor-pointer"
                          >
                            {hiddenCount} {hiddenCount === 1 ? 'other' : 'others'}
                          </button>
                        </>
                      )}
                    </p>
                  )
                })()}

                {/* Comments */}
                {post.comments.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {post.comments.map((c) => (
                      <div key={c.id} className="flex items-start justify-between gap-2 text-sm font-karla">
                        <p className="text-zinc-700">
                          <strong className="text-black mr-1.5">{c.guestName}</strong>
                          {c.body}
                        </p>
                        {c.canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteComment(post.id, c.id)}
                            className="text-xs text-zinc-400 hover:text-red-600 shrink-0 cursor-pointer"
                            aria-label="Delete comment"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => handleAddComment(post.id, e)}
                  className="flex items-center gap-2 pt-1"
                >
                  <input
                    type="text"
                    value={commentDrafts[post.id] ?? ''}
                    onChange={(e) =>
                      setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                    }
                    placeholder="Add a comment..."
                    className="flex-1 px-3 py-1.5 rounded-lg border border-zinc-200 focus:border-sage focus:outline-none font-karla text-sm text-black"
                  />
                  <button
                    type="submit"
                    disabled={!(commentDrafts[post.id] ?? '').trim() || submittingComment[post.id]}
                    className="px-3.5 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-karla font-medium hover:bg-black disabled:opacity-40 cursor-pointer"
                  >
                    Post
                  </button>
                </form>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Infinite scroll sentinel */}
      {hasMoreItems && (
        <div ref={loadMoreSentinelRef} className="flex justify-center py-4">
          {isLoadingMore && (
            <div className="inline-flex items-center gap-2 text-xs font-karla text-zinc-400">
              <span className="w-4 h-4 rounded-full border-2 border-zinc-300 border-t-zinc-600 animate-spin" />
              <span>Loading more…</span>
            </div>
          )}
        </div>
      )}

      {/* Lightbox modal (Embla carousel with swipe, keyboard, tagging, and Share/Save) */}
      {lightbox && (
        <LightboxModal
          key={lightbox.post.id}
          post={lightbox.post}
          initialIndex={lightbox.mediaIndex}
          itemPosters={lightbox.itemPosters}
          guestDirectory={guestDirectory}
          savingMedia={savingMedia}
          onClose={() => setLightbox(null)}
          onSaveOrShare={handleSaveOrShareMedia}
          onTagAdded={handleTagAdded}
          onTagRemoved={handleTagRemoved}
        />
      )}
    </div>
  )
}

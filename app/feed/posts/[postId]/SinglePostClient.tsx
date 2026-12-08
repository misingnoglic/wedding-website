'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import MuxPlayer from '@mux/mux-player-react'
import {
  Check,
  Heart,
  Link2,
  MessageCircle,
  Pencil,
  Trash2,
} from 'lucide-react'
import type {
  FeedMediaItem,
  FeedPostItem,
  FeedTagItem,
  GuestDirectoryItem,
} from '@/lib/feedData'
import { eventLabel } from '@/lib/feedEvents'
import LightboxModal from '../../LightboxModal'
import { MUX_PLAYER_BRAND_PROPS, MUX_PLAYER_CLEAN_STYLE } from '../../muxPlayerTheme'

interface SinglePostClientProps {
  initialPost: FeedPostItem
  activeGuest: { id: string; name: string } | null
  guestDirectory: GuestDirectoryItem[]
}

function formatDate(iso: string | null): string {
  if (!iso) return ''
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(new Date(iso))
  } catch {
    return ''
  }
}

function pauseOtherVideos(activeEl: EventTarget | null) {
  if (typeof document === 'undefined') return
  document.querySelectorAll('mux-player').forEach((el) => {
    if (el !== activeEl && typeof (el as unknown as HTMLMediaElement).pause === 'function') {
      ;(el as unknown as HTMLMediaElement).pause()
    }
  })
}

export default function SinglePostClient({
  initialPost,
  activeGuest,
  guestDirectory,
}: SinglePostClientProps) {
  const router = useRouter()
  const [post, setPost] = useState<FeedPostItem>(initialPost)
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null)
  const [savingMedia, setSavingMedia] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)

  // Edit state
  const [editing, setEditing] = useState(false)
  const [editCaptionDraft, setEditCaptionDraft] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)

  // Like / comment state
  const [likeInFlight, setLikeInFlight] = useState(false)
  const [expandedLikes, setExpandedLikes] = useState(false)
  const [commentDraft, setCommentDraft] = useState('')
  const [submittingComment, setSubmittingComment] = useState(false)

  async function handleCopyLink() {
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/feed/posts/${post.id}`
        : `/feed/posts/${post.id}`
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url)
      }
      setCopiedLink(true)
      setTimeout(() => setCopiedLink(false), 2000)
    } catch {}
  }

  async function handleToggleLike() {
    if (likeInFlight) return
    const nextLiked = !post.likedByMe
    const prevPost = post

    const nextLikedBy = nextLiked
      ? activeGuest
        ? [
            { id: activeGuest.id, name: activeGuest.name },
            ...post.likedBy.filter((g) => g.id !== activeGuest.id),
          ]
        : post.likedBy
      : activeGuest
        ? post.likedBy.filter((g) => g.id !== activeGuest.id)
        : post.likedBy

    setLikeInFlight(true)
    setPost({
      ...post,
      likedByMe: nextLiked,
      likeCount: Math.max(0, post.likeCount + (nextLiked ? 1 : -1)),
      likedBy: nextLikedBy,
    })

    try {
      const res = await fetch(`/api/feed/posts/${post.id}/like`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ liked: nextLiked }),
      })
      if (!res.ok) {
        setPost(prevPost)
      } else {
        const data = (await res.json()) as { liked: boolean; likeCount: number }
        setPost((curr) => ({
          ...curr,
          likedByMe: data.liked,
          likeCount: data.likeCount,
        }))
      }
    } catch {
      setPost(prevPost)
    } finally {
      setLikeInFlight(false)
    }
  }

  async function handleAddComment(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = commentDraft.trim()
    if (!trimmed || submittingComment) return
    setSubmittingComment(true)
    try {
      const res = await fetch(`/api/feed/posts/${post.id}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: trimmed }),
      })
      if (res.ok) {
        const data = (await res.json()) as {
          comment: {
            id: string
            guestId: string
            guestName: string
            body: string
            createdAt: string
            canDelete: boolean
          }
        }
        setPost((curr) => ({
          ...curr,
          comments: [...curr.comments, data.comment],
        }))
        setCommentDraft('')
      }
    } finally {
      setSubmittingComment(false)
    }
  }

  async function handleDeleteComment(commentId: string) {
    const res = await fetch(`/api/feed/comments/${commentId}`, { method: 'DELETE' })
    if (res.ok) {
      setPost((curr) => ({
        ...curr,
        comments: curr.comments.filter((c) => c.id !== commentId),
      }))
    }
  }

  async function handleSaveEdit() {
    if (savingEdit) return
    const trimmed = editCaptionDraft.trim()
    if (post.media.length === 0 && !trimmed) {
      setEditError('A note cannot be empty.')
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
        setEditError(err?.error ?? 'Could not save changes.')
        return
      }
      const data = (await res.json()) as { post: { caption: string | null } }
      setPost((curr) => ({ ...curr, caption: data.post.caption }))
      setEditing(false)
    } catch {
      setEditError('Could not save changes.')
    } finally {
      setSavingEdit(false)
    }
  }

  async function handleDeletePost() {
    if (!window.confirm('Delete this post? This cannot be undone.')) return
    const res = await fetch(`/api/feed/posts/${post.id}`, { method: 'DELETE' })
    if (res.ok) {
      router.push('/feed')
      router.refresh()
    }
  }

  async function handleSaveOrShare(media: FeedMediaItem) {
    if (!media.fullUrl || savingMedia) return
    setSavingMedia(true)
    try {
      const ext = media.kind === 'video' ? 'mp4' : 'jpg'
      const filename = `arya-christa-wedding-${media.id}.${ext}`
      if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
        try {
          const resp = await fetch(media.fullUrl)
          const blob = await resp.blob()
          const file = new File([blob], filename, {
            type: blob.type || (media.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
          })
          if (navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file] })
            return
          }
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError') return
        }
      }
      const a = document.createElement('a')
      a.href = media.fullUrl
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
    } finally {
      setSavingMedia(false)
    }
  }

  function handleTagAdded(mediaId: string, tag: FeedTagItem) {
    setPost((curr) => ({
      ...curr,
      media: curr.media.map((m) =>
        m.id === mediaId
          ? { ...m, tags: [...m.tags.filter((t) => t.guestId !== tag.guestId), tag] }
          : m
      ),
    }))
  }

  function handleTagRemoved(mediaId: string, guestId: string) {
    setPost((curr) => ({
      ...curr,
      media: curr.media.map((m) =>
        m.id === mediaId
          ? { ...m, tags: m.tags.filter((t) => t.guestId !== guestId) }
          : m
      ),
    }))
  }

  const uniqueTagNames = Array.from(
    new Set(post.media.flatMap((m) => m.tags.map((t) => t.guestName)))
  )

  return (
    <>
      <article className="bg-white/95 rounded-2xl border border-zinc-200/80 shadow-sm overflow-hidden">
        {/* Post header */}
        <div className="flex items-center justify-between px-5 py-4 gap-3">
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
              <p className="font-karla text-xs text-zinc-400">
                {formatDate(post.media[0]?.takenAt ?? post.createdAt)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleCopyLink}
              className="inline-flex items-center gap-1 text-xs font-karla text-zinc-400 hover:text-black transition-colors cursor-pointer"
            >
              {copiedLink ? (
                <>
                  <Check className="w-3.5 h-3.5 text-sage" strokeWidth={2} />
                  <span className="text-sage">Copied</span>
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Copy link</span>
                </>
              )}
            </button>

            {post.canEdit && !editing && (
              <button
                type="button"
                onClick={() => {
                  setEditing(true)
                  setEditCaptionDraft(post.caption ?? '')
                  setEditError(null)
                }}
                className="inline-flex items-center gap-1 text-xs font-karla text-zinc-400 hover:text-black transition-colors cursor-pointer"
              >
                <Pencil className="w-3 h-3" strokeWidth={1.75} />
                <span>Edit</span>
              </button>
            )}
            {post.canEdit && (
              <button
                type="button"
                onClick={handleDeletePost}
                className="inline-flex items-center gap-1 text-xs font-karla text-zinc-400 hover:text-red-600 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3 h-3" strokeWidth={1.75} />
                <span>Delete</span>
              </button>
            )}
          </div>
        </div>

        {/* Media */}
        {post.media.length > 0 && (
          <div
            className={
              post.media.length === 1
                ? 'grid grid-cols-1'
                : post.media.length === 2
                  ? 'grid grid-cols-2 gap-0.5'
                  : 'grid grid-cols-2 sm:grid-cols-3 gap-0.5'
            }
          >
            {post.media.map((m, idx) => {
              const src =
                post.media.length === 1
                  ? m.displayUrl ?? m.thumbUrl
                  : m.thumbUrl ?? m.displayUrl

              if (m.kind === 'video') {
                if (m.muxStatus === 'ready' && m.muxPlaybackId) {
                  const isPortrait = Boolean(m.width && m.height && m.height > m.width)
                  return (
                    <div
                      key={m.id}
                      className={`relative overflow-hidden bg-black ${
                        post.media.length === 1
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
                        onClick={() => setLightboxIndex(idx)}
                        className="absolute top-2.5 right-2.5 z-10 px-2.5 py-1 rounded-full bg-black/60 hover:bg-black/80 text-white text-[11px] font-karla cursor-pointer backdrop-blur-sm"
                      >
                        Expand
                      </button>
                    </div>
                  )
                }

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setLightboxIndex(idx)}
                    className={`relative overflow-hidden bg-zinc-900 text-zinc-200 cursor-pointer flex flex-col items-center justify-center gap-2.5 px-4 text-center ${
                      post.media.length === 1 ? 'w-full h-72' : 'aspect-square'
                    }`}
                  >
                    <span className="text-xs font-karla text-zinc-200">
                      {m.muxStatus === 'errored'
                        ? 'Video could not be processed'
                        : 'Processing video…'}
                    </span>
                  </button>
                )
              }

              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  className={`relative overflow-hidden bg-zinc-100 cursor-pointer ${
                    post.media.length === 1
                      ? 'max-h-[34rem] flex items-center justify-center'
                      : 'aspect-square'
                  }`}
                >
                  {src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={src}
                      alt={post.caption || 'Wedding photo'}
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
                </button>
              )
            })}
          </div>
        )}

        {/* Inline edit form */}
        {editing && (
          <div className="px-5 pb-2 pt-3 space-y-2">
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
                onClick={handleSaveEdit}
                className="px-3.5 py-1.5 rounded-lg bg-sage text-white text-xs font-karla font-medium hover:opacity-95 cursor-pointer disabled:opacity-50"
              >
                {savingEdit ? 'Saving…' : 'Save'}
              </button>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => {
                  setEditing(false)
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
        {!editing && post.media.length === 0 && post.caption && (
          <div className="px-5 pb-2 pt-0.5">
            <p
              className={`font-karla text-zinc-900 whitespace-pre-wrap leading-relaxed ${
                post.caption.length <= 180 ? 'text-base sm:text-lg' : 'text-[15px]'
              }`}
            >
              {post.caption}
            </p>
          </div>
        )}

        {/* Caption, tags, likes, comments */}
        <div className="px-5 py-4 space-y-3">
          {!editing && post.media.length > 0 && post.caption && (
            <p className="font-karla text-sm text-zinc-800 whitespace-pre-wrap leading-relaxed">
              {post.caption}
            </p>
          )}

          {uniqueTagNames.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {uniqueTagNames.map((name) => (
                <span
                  key={name}
                  className="text-xs font-karla px-2.5 py-0.5 rounded-full bg-sage/10 text-zinc-700"
                >
                  {name}
                </span>
              ))}
            </div>
          )}

          {/* Action bar */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 border-t border-zinc-100">
            <button
              type="button"
              onClick={handleToggleLike}
              aria-label={post.likedByMe ? 'Unlike post' : 'Like post'}
              className={`inline-flex items-center gap-1.5 text-sm font-karla transition-colors cursor-pointer ${
                post.likedByMe ? 'text-rose-600 font-medium' : 'text-zinc-500 hover:text-black'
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

          {/* Liked by summary */}
          {post.likeCount > 0 && (() => {
            const likers = post.likedBy ?? []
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
                {expandedLikes || likers.length <= 2 ? (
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
                    {expandedLikes && likers.length > 2 && (
                      <>
                        {' '}
                        <button
                          type="button"
                          onClick={() => setExpandedLikes(false)}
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
                      onClick={() => setExpandedLikes(true)}
                      className="font-medium text-black hover:underline underline-offset-2 cursor-pointer"
                    >
                      {hiddenCount} {hiddenCount === 1 ? 'other' : 'others'}
                    </button>
                  </>
                )}
              </p>
            )
          })()}

          {/* Comments list */}
          {post.comments.length > 0 && (
            <div className="space-y-2 pt-1">
              {post.comments.map((c) => (
                <div
                  key={c.id}
                  className="flex items-start justify-between gap-2 text-sm font-karla"
                >
                  <p className="text-zinc-700">
                    <strong className="text-black mr-1.5">{c.guestName}</strong>
                    {c.body}
                  </p>
                  {c.canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDeleteComment(c.id)}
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

          {/* Add comment */}
          <form onSubmit={handleAddComment} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
              placeholder="Add a comment..."
              maxLength={1000}
              className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 focus:outline-none focus:border-sage font-karla text-sm text-black bg-zinc-50/70"
            />
            <button
              type="submit"
              disabled={submittingComment || !commentDraft.trim()}
              className="px-3.5 py-2 rounded-xl bg-black text-white text-xs font-karla font-medium hover:bg-zinc-800 transition-colors cursor-pointer disabled:opacity-40"
            >
              Post
            </button>
          </form>
        </div>
      </article>

      {lightboxIndex !== null && post.media.length > 0 && (
        <LightboxModal
          post={post}
          initialIndex={lightboxIndex}
          guestDirectory={guestDirectory}
          savingMedia={savingMedia}
          onClose={() => setLightboxIndex(null)}
          onSaveOrShare={handleSaveOrShare}
          onTagAdded={handleTagAdded}
          onTagRemoved={handleTagRemoved}
        />
      )}
    </>
  )
}

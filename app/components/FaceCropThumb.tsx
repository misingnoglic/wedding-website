'use client'

import { useState } from 'react'

interface FaceCropThumbProps {
  photoUrl: string | null
  boxX: number
  boxY: number
  boxW: number
  boxH: number
  className?: string
  alt?: string
}

// Renders a square thumbnail zoomed directly onto a normalized face bounding box
// (boxX, boxY, boxW, boxH in 0..1) using the image's natural dimensions so
// neither portrait nor landscape photos are distorted.
export default function FaceCropThumb({
  photoUrl,
  boxX,
  boxY,
  boxW,
  boxH,
  className = 'w-16 h-16 rounded-xl',
  alt = '',
}: FaceCropThumbProps) {
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)

  if (!photoUrl) {
    return <div className={`${className} bg-zinc-100 border border-zinc-200 shrink-0`} />
  }

  let imgStyle: React.CSSProperties
  if (dims && dims.w > 0 && dims.h > 0) {
    const imgW = dims.w
    const imgH = dims.h
    const fx = boxX * imgW
    const fy = boxY * imgH
    const fw = Math.max(1, boxW * imgW)
    const fh = Math.max(1, boxH * imgH)

    // Padded square crop around the face (~1.65x the larger face dimension)
    const side = Math.min(Math.max(fw, fh) * 1.65, Math.min(imgW, imgH))
    const cx = fx + fw / 2
    const cy = fy + fh / 2
    const cropX = Math.max(0, Math.min(imgW - side, cx - side / 2))
    const cropY = Math.max(0, Math.min(imgH - side, cy - side / 2))

    imgStyle = {
      position: 'absolute',
      width: `${(imgW / side) * 100}%`,
      height: `${(imgH / side) * 100}%`,
      left: `${-(cropX / side) * 100}%`,
      top: `${-(cropY / side) * 100}%`,
      maxWidth: 'none',
      maxHeight: 'none',
    }
  } else {
    // Fallback before naturalWidth/Height arrives
    const cx = Math.min(100, Math.max(0, (boxX + boxW / 2) * 100))
    const cy = Math.min(100, Math.max(0, (boxY + boxH / 2) * 100))
    imgStyle = {
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      objectPosition: `${cx}% ${cy}%`,
    }
  }

  return (
    <div
      className={`${className} overflow-hidden bg-zinc-100 border border-zinc-200 relative shrink-0`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={photoUrl}
        alt={alt}
        style={imgStyle}
        onLoad={(e) => {
          const img = e.currentTarget
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setDims({ w: img.naturalWidth, h: img.naturalHeight })
          }
        }}
      />
    </div>
  )
}

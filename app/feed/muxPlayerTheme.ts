import type { CSSProperties } from 'react'

/** Shared wedding-branded theme for all <MuxPlayer> instances in the Photo Feed. */
export const MUX_PLAYER_BRAND_PROPS = {
  accentColor: '#9CA986',
  primaryColor: '#ffffff',
  secondaryColor: 'rgba(0, 0, 0, 0.45)',
} as const

export const MUX_PLAYER_CLEAN_STYLE = {
  '--seek-backward-button': 'none',
  '--seek-forward-button': 'none',
  '--playback-rate-button': 'none',
  '--pip-button': 'none',
  '--media-control-background': 'transparent',
  '--media-control-hover-background': 'rgba(255, 255, 255, 0.14)',
  '--media-font-family': 'var(--font-karla), sans-serif',
} as CSSProperties

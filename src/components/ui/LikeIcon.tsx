import type { CSSProperties } from 'react'

export const DEFAULT_LIKE_EMOJI = '👍'

export function isDefaultLikeEmoji(value?: string | null): boolean {
  return !value || value.trim() === DEFAULT_LIKE_EMOJI
}

type LikeIconProps = {
  size?: number
  className?: string
  style?: CSSProperties
  title?: string
  variant?: 'composer' | 'preview' | 'message' | 'floating'
}

/**
 * Signature TDuyyMessage Like (thumbs-up) icon synced with `--chat-theme-color`
 * and Light/Dark mode without multi-color gradients.
 */
export function LikeIcon({
  size = 22,
  className = '',
  style,
  title,
  variant = 'composer',
}: LikeIconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`app-like-icon app-like-icon--${variant} ${className}`.trim()}
      style={style}
      role={title ? 'img' : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : null}
      {/* Cuff / wristband */}
      <rect
        x="3.5"
        y="14"
        width="6.5"
        height="13"
        rx="2.6"
        className="app-like-icon__cuff"
      />
      {/* Cuff accent pip */}
      <circle cx="6.75" cy="23.25" r="1.2" className="app-like-icon__pip" />
      {/* Hand & raised thumb silhouette */}
      <path
        d="M11.8 14.35L15.42 6.02C15.96 4.78 17.34 4.16 18.62 4.58C19.93 5.01 20.66 6.39 20.28 7.72L19.05 12H25.1C27.28 12 28.86 14.08 28.26 16.18L26.02 24.02C25.55 25.67 24.04 26.8 22.33 26.8H13.5C12.12 26.8 11 25.68 11 24.3V16.1C11 15.5 11.31 14.9 11.8 14.35Z"
        className="app-like-icon__hand"
      />
      {/* Subtle inner ridge highlight for crisp depth */}
      <path
        d="M17.35 7.45L15.55 11.75"
        strokeWidth="1.65"
        strokeLinecap="round"
        className="app-like-icon__shine"
      />
      {/* Knuckle contour notches */}
      <path
        d="M23.2 16.8H25.1M22.7 20.1H24.35M22.1 23.35H23.5"
        strokeWidth="1.5"
        strokeLinecap="round"
        className="app-like-icon__notch"
      />
    </svg>
  )
}

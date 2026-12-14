import { cn } from '@/lib/cn'
import { APP_NAME } from '@/lib/config'

/**
 * A note with its stem down, set on a staff: it also reads as the “p” of Portée.
 */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={cn('shrink-0', className)}>
      <rect width="32" height="32" rx="8.5" className="fill-fg" />
      <g className="stroke-canvas" strokeWidth="1" strokeLinecap="round" opacity="0.32">
        <path d="M7 8.5h18M7 12.25h18M7 16h18M7 19.75h18M7 23.5h18" />
      </g>
      <path d="M13.45 13.6V26" className="stroke-canvas" strokeWidth="1.9" strokeLinecap="round" />
      <ellipse cx="17.6" cy="13.9" rx="4.3" ry="3.15" transform="rotate(-20 17.6 13.9)" className="fill-canvas" />
    </svg>
  )
}

export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      {!compact && <span className="text-[15px] font-semibold tracking-[-0.015em] text-fg">{APP_NAME}</span>}
    </span>
  )
}

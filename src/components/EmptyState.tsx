import { m } from 'motion/react'
import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface EmptyStateProps {
  icon: ReactNode
  title: string
  description?: ReactNode
  actions?: ReactNode
  className?: string
  size?: 'md' | 'lg'
}

export function EmptyState({ icon, title, description, actions, className, size = 'md' }: EmptyStateProps) {
  return (
    <m.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        'mx-auto flex max-w-md flex-col items-center text-center',
        size === 'lg' ? 'py-20 sm:py-28' : 'py-14 sm:py-20',
        className,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-center rounded-full text-fg-2 ring-1 ring-line-strong ring-inset',
          size === 'lg' ? 'size-16 [&_svg]:size-7' : 'size-14 [&_svg]:size-6',
        )}
      >
        {icon}
      </div>
      <h2 className={cn('mt-6 font-semibold tracking-[-0.015em] text-fg', size === 'lg' ? 'text-xl' : 'text-[17px]')}>
        {title}
      </h2>
      {description && <p className="mt-2 text-[15px] leading-relaxed text-pretty text-fg-2">{description}</p>}
      {actions && <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">{actions}</div>}
    </m.div>
  )
}

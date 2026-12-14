import type { ReactNode } from 'react'
import { cn } from '@/lib/cn'

interface PageHeaderProps {
  title: ReactNode
  eyebrow?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  className?: string
}

export function PageHeader({ title, eyebrow, subtitle, actions, className }: PageHeaderProps) {
  return (
    <header className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-4', className)}>
      <div className="min-w-0">
        {eyebrow && <div className="mb-2 text-[13px] text-fg-3">{eyebrow}</div>}
        <h1 className="text-[28px] leading-[1.1] font-semibold tracking-[-0.025em] text-balance text-fg sm:text-[34px]">
          {title}
        </h1>
        {subtitle && <p className="mt-2 text-[15px] text-fg-2">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}

interface SectionProps {
  title: string
  action?: ReactNode
  children: ReactNode
  className?: string
}

export function Section({ title, action, children, className }: SectionProps) {
  return (
    <section className={className} aria-label={title}>
      <div className="mb-4 flex items-center justify-between gap-4">
        <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

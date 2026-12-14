import type { HTMLAttributes } from 'react'
import { cn } from '@/lib/cn'

export function Kbd({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] px-1.5 font-sans text-[11px] font-medium text-fg-3 ring-1 ring-inset ring-line-strong',
        className,
      )}
      {...props}
    />
  )
}

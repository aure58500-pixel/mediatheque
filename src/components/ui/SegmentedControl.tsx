import { m } from 'motion/react'
import { ToggleGroup } from 'radix-ui'
import { useId, type ReactNode } from 'react'
import { cn } from '@/lib/cn'

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
  /** Accessible name when the label is an icon. */
  ariaLabel?: string
}

interface SegmentedControlProps<T extends string> {
  value: T
  onValueChange: (value: T) => void
  options: readonly SegmentOption<T>[]
  label: string
  size?: 'sm' | 'md'
  className?: string
  disabled?: boolean
}

export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  label,
  size = 'md',
  className,
  disabled,
}: SegmentedControlProps<T>) {
  const layoutId = useId()
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      // A segmented control always keeps one option selected.
      onValueChange={(next) => next && onValueChange(next as T)}
      aria-label={label}
      disabled={disabled}
      className={cn(
        'inline-flex shrink-0 items-center rounded-[11px] bg-subtle p-[3px] ring-1 ring-inset ring-line',
        disabled && 'opacity-40',
        className,
      )}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <ToggleGroup.Item
            key={option.value}
            value={option.value}
            aria-label={option.ariaLabel}
            className={cn(
              'relative inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors duration-150',
              size === 'sm' ? 'h-7 min-w-8 px-2.5 text-xs' : 'h-8 min-w-9 px-3 text-[13px]',
              active ? 'text-fg' : 'text-fg-2 hover:text-fg',
              '[&_svg]:shrink-0',
            )}
          >
            {active && (
              <m.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-lg bg-canvas shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_rgb(0_0_0/0.04)] dark:bg-line-strong dark:shadow-[0_0_0_1px_rgb(255_255_255/0.06)]"
                transition={{ type: 'spring', bounce: 0.12, duration: 0.38 }}
              />
            )}
            <span className="relative z-10 inline-flex items-center gap-1.5">{option.label}</span>
          </ToggleGroup.Item>
        )
      })}
    </ToggleGroup.Root>
  )
}

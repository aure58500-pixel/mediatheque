import { Slot } from 'radix-ui'
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'
import { cn } from '@/lib/cn'
import { Tooltip } from './Tooltip'

type Variant = 'primary' | 'secondary' | 'ghost'
type Size = 'sm' | 'md' | 'lg'

const base =
  'relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-medium ' +
  'transition-[background-color,color,box-shadow,transform,opacity] duration-150 ease-out-soft ' +
  'active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0'

const variants: Record<Variant, string> = {
  primary: 'bg-fg text-canvas hover:bg-fg/88',
  secondary: 'bg-canvas text-fg ring-1 ring-inset ring-line-strong hover:bg-subtle',
  ghost: 'text-fg-2 hover:bg-subtle hover:text-fg data-[state=open]:bg-subtle data-[state=open]:text-fg',
}

const sizes: Record<Size, string> = {
  sm: 'h-8 rounded-[9px] px-3 text-[13px]',
  md: 'h-9 rounded-[10px] px-3.5 text-sm',
  lg: 'h-11 rounded-xl px-5 text-[15px]',
}

const iconSizes: Record<Size, string> = {
  sm: 'size-8 rounded-[9px]',
  md: 'size-9 rounded-[10px]',
  lg: 'size-11 rounded-xl',
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  /** Renders the child element (e.g. a router Link) with the button styles. */
  asChild?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function Button({ variant = 'primary', size = 'md', asChild, className, type, ...props }: ButtonProps) {
  const Component = asChild ? Slot.Root : 'button'
  return (
    <Component
      type={asChild ? undefined : (type ?? 'button')}
      className={cn(base, variants[variant], sizes[size], className)}
      {...props}
    />
  )
}

export interface IconButtonProps extends Omit<ButtonProps, 'children' | 'aria-label'> {
  /** Accessible name, also shown as a tooltip. */
  label: string
  icon: ReactNode
  shortcut?: string
  tooltipSide?: 'top' | 'right' | 'bottom' | 'left'
  /** Disable the tooltip, e.g. when a visible label already exists nearby. */
  noTooltip?: boolean
}

export function IconButton({
  label,
  icon,
  shortcut,
  tooltipSide = 'top',
  noTooltip,
  variant = 'ghost',
  size = 'md',
  className,
  ...props
}: IconButtonProps) {
  const button = (
    <Button
      variant={variant}
      size={size}
      aria-label={label}
      aria-keyshortcuts={shortcut}
      className={cn(iconSizes[size], 'px-0', className)}
      {...props}
    >
      {icon}
    </Button>
  )
  if (noTooltip) return button
  return (
    <Tooltip label={label} shortcut={shortcut} side={tooltipSide}>
      {button}
    </Tooltip>
  )
}

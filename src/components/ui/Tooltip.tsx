import { Tooltip as TooltipPrimitive } from 'radix-ui'
import type { ReactElement } from 'react'
import { useMediaQuery } from '@/lib/hooks'
import { Kbd } from './Kbd'

export const TooltipProvider = TooltipPrimitive.Provider

interface TooltipProps {
  label: string
  shortcut?: string
  side?: 'top' | 'right' | 'bottom' | 'left'
  /** Render the trigger alone (e.g. when the label is already visible). */
  disabled?: boolean
  children: ReactElement
}

/**
 * Hover tooltips for mouse and trackpad users. On touch screens they are not
 * rendered at all: there is no hover, and they would pop up when the focus
 * returns to a button after closing a menu.
 */
export function Tooltip({ label, shortcut, side = 'top', disabled, children }: TooltipProps) {
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)')
  if (disabled || !finePointer) return children
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          side={side}
          sideOffset={8}
          collisionPadding={8}
          className="pop-in z-[70] flex origin-(--radix-tooltip-content-transform-origin) items-center gap-2 rounded-lg bg-fg px-2.5 py-1.5 text-xs font-medium text-canvas shadow-float select-none"
        >
          {label}
          {shortcut && <Kbd className="bg-transparent text-canvas/70 ring-canvas/25">{shortcut}</Kbd>}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  )
}

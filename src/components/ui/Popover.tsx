import { Popover as PopoverPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/cn'

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export const PopoverClose = PopoverPrimitive.Close
export const PopoverAnchor = PopoverPrimitive.Anchor

export function PopoverContent({
  className,
  sideOffset = 10,
  align = 'center',
  ...props
}: ComponentProps<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        sideOffset={sideOffset}
        align={align}
        collisionPadding={10}
        className={cn(
          'pop-in z-[60] w-72 max-w-[calc(100vw-20px)] origin-(--radix-popover-content-transform-origin) rounded-2xl bg-canvas p-4 text-sm text-fg shadow-float ring-1 ring-line outline-none dark:ring-line-strong',
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  )
}

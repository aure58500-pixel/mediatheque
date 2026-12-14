import { Check, ChevronRight } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn'

export const Menu = DropdownMenu.Root
export const MenuTrigger = DropdownMenu.Trigger
export const MenuGroup = DropdownMenu.Group
export const MenuRadioGroup = DropdownMenu.RadioGroup
export const MenuSub = DropdownMenu.Sub

const contentClass =
  'pop-in z-[60] min-w-[220px] max-w-[calc(100vw-16px)] overflow-hidden rounded-xl bg-canvas p-1 text-sm text-fg shadow-float ring-1 ring-line dark:ring-line-strong'

export function MenuContent({
  className,
  sideOffset = 6,
  align = 'end',
  ...props
}: ComponentProps<typeof DropdownMenu.Content>) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        sideOffset={sideOffset}
        align={align}
        collisionPadding={8}
        className={cn(contentClass, 'origin-(--radix-dropdown-menu-content-transform-origin)', className)}
        {...props}
      />
    </DropdownMenu.Portal>
  )
}

const itemClass =
  'relative flex h-9 cursor-default select-none items-center gap-2.5 rounded-lg px-2.5 outline-none ' +
  'transition-colors duration-100 data-[highlighted]:bg-subtle data-[disabled]:pointer-events-none data-[disabled]:opacity-40 ' +
  '[&_svg]:shrink-0 [&_svg]:text-fg-2'

interface MenuItemProps extends ComponentProps<typeof DropdownMenu.Item> {
  icon?: ReactNode
  shortcut?: string
}

export function MenuItem({ className, icon, shortcut, children, ...props }: MenuItemProps) {
  return (
    <DropdownMenu.Item className={cn(itemClass, className)} {...props}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut && <span className="text-xs text-fg-3">{shortcut}</span>}
    </DropdownMenu.Item>
  )
}

export function MenuCheckboxItem({ className, children, ...props }: ComponentProps<typeof DropdownMenu.CheckboxItem>) {
  return (
    <DropdownMenu.CheckboxItem className={cn(itemClass, 'pr-8', className)} {...props}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <DropdownMenu.ItemIndicator className="absolute right-2.5 flex items-center">
        <Check size={16} strokeWidth={1.75} />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.CheckboxItem>
  )
}

export function MenuRadioItem({ className, children, ...props }: ComponentProps<typeof DropdownMenu.RadioItem>) {
  return (
    <DropdownMenu.RadioItem className={cn(itemClass, 'pr-8', className)} {...props}>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <DropdownMenu.ItemIndicator className="absolute right-2.5 flex items-center">
        <Check size={16} strokeWidth={1.75} />
      </DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  )
}

export function MenuLabel({ className, ...props }: ComponentProps<typeof DropdownMenu.Label>) {
  return (
    <DropdownMenu.Label
      className={cn('px-2.5 pt-2 pb-1 text-[11px] font-medium tracking-[0.04em] text-fg-3 uppercase', className)}
      {...props}
    />
  )
}

export function MenuSeparator({ className, ...props }: ComponentProps<typeof DropdownMenu.Separator>) {
  return <DropdownMenu.Separator className={cn('mx-1 my-1 h-px bg-line', className)} {...props} />
}

interface MenuSubTriggerProps extends ComponentProps<typeof DropdownMenu.SubTrigger> {
  icon?: ReactNode
}

export function MenuSubTrigger({ className, icon, children, ...props }: MenuSubTriggerProps) {
  return (
    <DropdownMenu.SubTrigger className={cn(itemClass, 'data-[state=open]:bg-subtle', className)} {...props}>
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <ChevronRight size={16} strokeWidth={1.5} />
    </DropdownMenu.SubTrigger>
  )
}

export function MenuSubContent({ className, ...props }: ComponentProps<typeof DropdownMenu.SubContent>) {
  return (
    <DropdownMenu.Portal>
      <DropdownMenu.SubContent
        sideOffset={6}
        collisionPadding={8}
        className={cn(
          contentClass,
          'max-h-[min(360px,var(--radix-dropdown-menu-content-available-height))] overflow-y-auto',
          'origin-(--radix-dropdown-menu-content-transform-origin)',
          className,
        )}
        {...props}
      />
    </DropdownMenu.Portal>
  )
}

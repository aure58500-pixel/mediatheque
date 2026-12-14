import { X } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'
import { AlertDialog as AlertPrimitive, Dialog as DialogPrimitive } from 'radix-ui'
import { useRef, type ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { Button, IconButton } from './Button'

/**
 * Our dialogs are opened from menus, cards or shortcuts rather than from a
 * Radix trigger: remember what had the focus and give it back on close.
 */
function useReturnFocus() {
  const previous = useRef<HTMLElement | null>(null)
  return {
    onOpenAutoFocus: (event: Event) => {
      previous.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
      // Fields marked with data-autofocus receive the focus (instead of the native
      // autoFocus attribute, which would run before we can remember the opener).
      const preferred = (event.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[data-autofocus]')
      if (preferred) {
        event.preventDefault()
        preferred.focus({ preventScroll: true })
      }
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault()
      const target = previous.current
      previous.current = null
      if (target?.isConnected) target.focus({ preventScroll: true })
    },
  }
}

const overlayMotion = {
  initial: { opacity: 0 },
  animate: { opacity: 1 },
  exit: { opacity: 0 },
  transition: { duration: 0.2 },
}

const panelMotion = {
  initial: { opacity: 0, y: 16, scale: 0.985 },
  animate: { opacity: 1, y: 0, scale: 1 },
  exit: { opacity: 0, y: 10, scale: 0.985 },
  transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] as const },
}

const sizes = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-md',
  lg: 'sm:max-w-xl',
  xl: 'sm:max-w-3xl',
}

const panelClass =
  'pointer-events-auto relative flex w-full flex-col overflow-hidden bg-canvas shadow-float ' +
  'max-h-[92dvh] rounded-t-[20px] sm:max-h-[min(88dvh,820px)] sm:rounded-[18px] ' +
  'ring-1 ring-line dark:ring-line-strong focus:outline-none'

interface DialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description?: ReactNode
  children?: ReactNode
  footer?: ReactNode
  size?: keyof typeof sizes
  /** Prevents closing by clicking outside or pressing Escape (e.g. during an import). */
  dismissible?: boolean
  className?: string
  bodyClassName?: string
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  size = 'md',
  dismissible = true,
  className,
  bodyClassName,
}: DialogProps) {
  const focus = useReturnFocus()
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(next) => (dismissible || next) && onOpenChange(next)}>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay asChild forceMount>
              <m.div className="fixed inset-0 z-50 bg-overlay" {...overlayMotion} />
            </DialogPrimitive.Overlay>
            <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
              <DialogPrimitive.Content
                asChild
                forceMount
                onOpenAutoFocus={focus.onOpenAutoFocus}
                onCloseAutoFocus={focus.onCloseAutoFocus}
                onEscapeKeyDown={(event) => !dismissible && event.preventDefault()}
                onPointerDownOutside={(event) => !dismissible && event.preventDefault()}
              >
                <m.div className={cn(panelClass, sizes[size], className)} {...panelMotion}>
                  <header className="px-6 pt-6 pr-14 pb-2">
                    <DialogPrimitive.Title className="text-[17px] font-semibold tracking-[-0.01em] text-fg">
                      {title}
                    </DialogPrimitive.Title>
                    {description ? (
                      <DialogPrimitive.Description className="mt-1 text-sm leading-relaxed text-fg-2">
                        {description}
                      </DialogPrimitive.Description>
                    ) : (
                      <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
                    )}
                  </header>
                  {children !== undefined && (
                    <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 py-4', bodyClassName)}>{children}</div>
                  )}
                  {footer && (
                    <footer className="flex flex-col-reverse gap-2 border-t border-line px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:items-center sm:justify-end sm:pb-4">
                      {footer}
                    </footer>
                  )}
                  {/* Last in the DOM so that opening the dialog focuses its content first. */}
                  {dismissible && (
                    <DialogPrimitive.Close asChild>
                      <IconButton
                        label="Fermer"
                        size="sm"
                        noTooltip
                        className="absolute top-5 right-4"
                        icon={<X size={18} strokeWidth={1.5} />}
                      />
                    </DialogPrimitive.Close>
                  )}
                </m.div>
              </DialogPrimitive.Content>
            </div>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  )
}

interface ConfirmDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: ReactNode
  description: ReactNode
  confirmLabel: string
  cancelLabel?: string
  onConfirm: () => void
  pending?: boolean
}

/** Confirmation for irreversible actions (deletion, reset). */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Annuler',
  onConfirm,
  pending,
}: ConfirmDialogProps) {
  const focus = useReturnFocus()
  return (
    <AlertPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <AlertPrimitive.Portal forceMount>
            <AlertPrimitive.Overlay asChild forceMount>
              <m.div className="fixed inset-0 z-50 bg-overlay" {...overlayMotion} />
            </AlertPrimitive.Overlay>
            <div className="pointer-events-none fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
              <AlertPrimitive.Content
                asChild
                forceMount
                onOpenAutoFocus={focus.onOpenAutoFocus}
                onCloseAutoFocus={focus.onCloseAutoFocus}
              >
                <m.div className={cn(panelClass, sizes.sm)} {...panelMotion}>
                  <div className="px-6 pt-6 pb-5">
                    <AlertPrimitive.Title className="text-[17px] font-semibold tracking-[-0.01em]">
                      {title}
                    </AlertPrimitive.Title>
                    <AlertPrimitive.Description className="mt-2 text-sm leading-relaxed text-fg-2">
                      {description}
                    </AlertPrimitive.Description>
                  </div>
                  <div className="flex flex-col-reverse gap-2 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:pb-6">
                    <AlertPrimitive.Cancel asChild>
                      <Button variant="secondary" className="max-sm:h-11">
                        {cancelLabel}
                      </Button>
                    </AlertPrimitive.Cancel>
                    <Button
                      className="max-sm:h-11"
                      disabled={pending}
                      onClick={() => {
                        onConfirm()
                      }}
                    >
                      {confirmLabel}
                    </Button>
                  </div>
                </m.div>
              </AlertPrimitive.Content>
            </div>
          </AlertPrimitive.Portal>
        )}
      </AnimatePresence>
    </AlertPrimitive.Root>
  )
}

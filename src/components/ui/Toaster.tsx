import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import { Toaster as Sonner } from 'sonner'
import { useResolvedTheme } from '@/lib/settings/hooks'

const iconProps = { size: 18, strokeWidth: 1.75 }

export function Toaster() {
  const theme = useResolvedTheme()
  return (
    <Sonner
      theme={theme}
      position="bottom-center"
      offset={24}
      mobileOffset={{ bottom: 'calc(84px + env(safe-area-inset-bottom))' }}
      gap={10}
      duration={4000}
      icons={{
        success: <CircleCheck {...iconProps} />,
        error: <CircleAlert {...iconProps} />,
        info: <Info {...iconProps} />,
        warning: <CircleAlert {...iconProps} />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-full items-center gap-3 rounded-2xl bg-fg px-4 py-3 text-canvas shadow-float sm:w-[380px] dark:ring-1 dark:ring-black/10',
          icon: 'flex shrink-0 items-center opacity-90',
          content: 'min-w-0 flex-1',
          title: 'text-sm leading-snug font-medium',
          description: 'mt-0.5 text-[13px] opacity-75',
          actionButton:
            'shrink-0 rounded-lg bg-canvas/15 px-2.5 py-1 text-[13px] font-medium text-canvas transition-colors hover:bg-canvas/25',
          cancelButton: 'shrink-0 rounded-lg px-2.5 py-1 text-[13px] text-canvas/70 hover:text-canvas',
        },
      }}
    />
  )
}

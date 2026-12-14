import { ArrowDownToLine } from 'lucide-react'
import { AnimatePresence, m } from 'motion/react'

/** Full-window hint shown while files are dragged over the app. */
export function DropOverlay({
  visible,
  title = 'Déposez vos partitions',
  hint = 'PDF, PNG ou JPG — plusieurs fichiers à la fois',
}: {
  visible: boolean
  title?: string
  hint?: string
}) {
  return (
    <AnimatePresence>
      {visible && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="pointer-events-none fixed inset-0 z-[80] flex items-center justify-center bg-canvas/85 backdrop-blur-sm"
          aria-hidden
        >
          <m.div
            initial={{ scale: 0.98 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="absolute inset-3 rounded-[28px] border-[1.5px] border-dashed border-fg/35 sm:inset-5"
          />
          <m.div
            initial={{ y: 8, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            className="relative flex flex-col items-center text-center"
          >
            <div className="flex size-16 items-center justify-center rounded-full bg-fg text-canvas shadow-float">
              <ArrowDownToLine size={26} strokeWidth={1.5} />
            </div>
            <p className="mt-6 text-xl font-semibold tracking-[-0.02em]">{title}</p>
            <p className="mt-1.5 text-[15px] text-fg-2">{hint}</p>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  )
}

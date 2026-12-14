import { Dialog } from '@/components/ui/Dialog'
import { ShortcutKeys } from './ReaderChrome'
import { READER_SHORTCUTS } from './shortcuts'

export function ShortcutsList() {
  return (
    <dl className="divide-y divide-line">
      {READER_SHORTCUTS.map((shortcut) => (
        <div key={shortcut.label} className="flex items-center justify-between gap-6 py-3">
          <dt className="text-sm text-fg">{shortcut.label}</dt>
          <dd className="shrink-0">
            <ShortcutKeys keys={shortcut.keys} />
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Raccourcis clavier"
      description="Les pédales tourne-pages Bluetooth fonctionnent aussi : elles envoient les flèches ou Page ↑ / Page ↓."
      size="lg"
      bodyClassName="pt-1 pb-5"
    >
      <ShortcutsList />
    </Dialog>
  )
}

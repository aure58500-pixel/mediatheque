import { Ellipsis, FolderClosed, FolderOpen, Pencil, Trash2, Upload } from 'lucide-react'
import { memo, useRef } from 'react'
import { Link, useNavigate } from 'react-router'
import { IconButton } from '@/components/ui/Button'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/Menu'
import { useLibraryDialogs } from '@/features/dialogs/context'
import { ScoreThumbnail } from '@/features/scores/ScoreThumbnail'
import { cn } from '@/lib/cn'
import { formatScoreCount } from '@/lib/format'
import type { Collection, Score } from '@/lib/storage/types'

const icon = { size: 16, strokeWidth: 1.5 }

interface CollectionCardProps {
  collection: Collection
  scores: Score[]
}

export const CollectionCard = memo(function CollectionCard({ collection, scores }: CollectionCardProps) {
  const preview = scores.slice(0, 3)
  return (
    <article className="group/card relative min-w-0">
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-subtle ring-1 ring-line ring-inset transition-[box-shadow,transform] duration-300 ease-out-soft group-hover/card:-translate-y-0.5 group-hover/card:shadow-soft">
        {preview.length === 0 ? (
          <div className="flex h-full items-center justify-center text-fg-3">
            <FolderClosed size={28} strokeWidth={1.25} />
          </div>
        ) : (
          <div className="absolute inset-x-0 bottom-0 h-[82%]">
            {preview.map((score, index) => (
              <ScoreThumbnail
                key={score.id}
                score={score}
                className={cn(
                  'absolute bottom-[-12%] aspect-[3/4] w-[44%] rounded-t-[7px] shadow-[0_2px_10px_rgb(0_0_0/0.12)] ring-1 ring-black/[0.06] transition-transform duration-500 ease-out-soft',
                  index === 0 && 'left-[28%] z-30 group-hover/card:-translate-y-1.5',
                  index === 1 && 'left-[8%] z-20 scale-[0.9] group-hover/card:-translate-x-1',
                  index === 2 && 'left-[48%] z-10 scale-[0.9] group-hover/card:translate-x-1',
                )}
              />
            ))}
          </div>
        )}
      </div>
      <div className="relative mt-3">
        <div className="min-w-0">
          <h3 className="truncate pr-7 text-sm leading-5 font-medium">
            <Link
              to={`/collections/${collection.id}`}
              className="outline-none after:absolute after:inset-0 after:rounded-2xl focus-visible:after:outline-2 focus-visible:after:outline-offset-4 focus-visible:after:outline-fg"
            >
              {collection.name}
            </Link>
          </h3>
          <p className="mt-0.5 text-[13px] leading-5 text-fg-3">
            {scores.length === 0 ? 'Vide' : formatScoreCount(scores.length)}
          </p>
        </div>
        <CollectionActionsMenu collection={collection} className="absolute -top-1.5 -right-1.5" />
      </div>
    </article>
  )
})

export function CollectionActionsMenu({
  collection,
  className,
  onDeleted,
  onImport,
  showOpen = true,
}: {
  collection: Collection
  className?: string
  onDeleted?: () => void
  /** Adds an “import into this collection” entry. */
  onImport?: () => void
  showOpen?: boolean
}) {
  const navigate = useNavigate()
  const dialogs = useLibraryDialogs()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openingDialog = useRef(false)

  const withDialog = (open: () => void) => () => {
    openingDialog.current = true
    triggerRef.current?.focus()
    open()
  }

  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <IconButton
          ref={triggerRef}
          label={`Actions pour la collection « ${collection.name} »`}
          size="sm"
          noTooltip
          className={cn('relative z-10', className)}
          icon={<Ellipsis size={18} strokeWidth={1.5} />}
        />
      </MenuTrigger>
      <MenuContent
        onCloseAutoFocus={(event) => {
          if (openingDialog.current) {
            event.preventDefault()
            openingDialog.current = false
          }
        }}
      >
        {showOpen && (
          <MenuItem icon={<FolderOpen {...icon} />} onSelect={() => navigate(`/collections/${collection.id}`)}>
            Ouvrir
          </MenuItem>
        )}
        {onImport && (
          <MenuItem icon={<Upload {...icon} />} onSelect={withDialog(onImport)}>
            Importer dans cette collection…
          </MenuItem>
        )}
        <MenuItem icon={<Pencil {...icon} />} onSelect={withDialog(() => dialogs.renameCollection(collection))}>
          Renommer…
        </MenuItem>
        <MenuSeparator />
        <MenuItem
          icon={<Trash2 {...icon} />}
          onSelect={withDialog(() => dialogs.deleteCollection(collection, { onDeleted }))}
        >
          Supprimer…
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

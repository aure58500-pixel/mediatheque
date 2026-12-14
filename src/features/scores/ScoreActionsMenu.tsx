import { BookOpen, Download, Ellipsis, FolderMinus, Folders, Pencil, Plus, Star, StarOff, Trash2 } from 'lucide-react'
import { useRef } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { IconButton } from '@/components/ui/Button'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuSub,
  MenuSubContent,
  MenuSubTrigger,
  MenuTrigger,
} from '@/components/ui/Menu'
import { cn } from '@/lib/cn'
import { useCollections } from '@/lib/data/collections'
import { useSetScoreCollections, useToggleFavorite } from '@/lib/data/scores'
import { downloadBlob } from '@/lib/download'
import { useStorage } from '@/lib/storage/context'
import { describeStorageError } from '@/lib/storage/errors'
import type { Collection, Score } from '@/lib/storage/types'
import { useLibraryDialogs } from '../dialogs/context'

const icon = { size: 16, strokeWidth: 1.5 }

interface ScoreActionsMenuProps {
  score: Score
  /** When shown inside a collection, offers to remove the score from it. */
  collection?: Collection
  className?: string
}

export function ScoreActionsMenu({ score, collection, className }: ScoreActionsMenuProps) {
  const navigate = useNavigate()
  const storage = useStorage()
  const dialogs = useLibraryDialogs()
  const toggleFavorite = useToggleFavorite()
  const setCollections = useSetScoreCollections()
  const { data: collections = [] } = useCollections()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openingDialog = useRef(false)
  const favorite = score.favoritedAt !== null

  /** Focus goes back to the “…” button once the dialog closes. */
  const withDialog = (open: () => void) => () => {
    openingDialog.current = true
    triggerRef.current?.focus()
    open()
  }

  const download = async () => {
    try {
      downloadBlob(await storage.getOriginalFile(score.id), score.file.name)
    } catch (error) {
      toast.error(describeStorageError(error))
    }
  }

  const toggleCollection = (id: string, checked: boolean) => {
    setCollections(
      score,
      checked ? [...score.collectionIds, id] : score.collectionIds.filter((collectionId) => collectionId !== id),
    )
  }

  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <IconButton
          ref={triggerRef}
          label={`Actions pour « ${score.title} »`}
          size="sm"
          noTooltip
          className={cn('relative z-10', className)}
          icon={<Ellipsis size={18} strokeWidth={1.5} />}
        />
      </MenuTrigger>
      <MenuContent
        onClick={(event) => event.stopPropagation()}
        onCloseAutoFocus={(event) => {
          if (openingDialog.current) {
            event.preventDefault()
            openingDialog.current = false
          }
        }}
      >
        <MenuItem icon={<BookOpen {...icon} />} onSelect={() => navigate(`/partition/${score.id}`)}>
          Ouvrir
        </MenuItem>
        <MenuItem icon={<Pencil {...icon} />} onSelect={withDialog(() => dialogs.editScore(score))}>
          Modifier…
        </MenuItem>
        <MenuItem
          icon={favorite ? <StarOff {...icon} /> : <Star {...icon} />}
          onSelect={() => toggleFavorite(score)}
        >
          {favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
        </MenuItem>
        <MenuSub>
          <MenuSubTrigger icon={<Folders {...icon} />}>Collections</MenuSubTrigger>
          <MenuSubContent>
            {collections.map((item) => (
              <MenuCheckboxItem
                key={item.id}
                checked={score.collectionIds.includes(item.id)}
                onCheckedChange={(checked) => toggleCollection(item.id, checked === true)}
                onSelect={(event) => event.preventDefault()}
              >
                {item.name}
              </MenuCheckboxItem>
            ))}
            {collections.length > 0 && <MenuSeparator />}
            <MenuItem
              icon={<Plus {...icon} />}
              onSelect={withDialog(() => dialogs.createCollection({ addScoreIds: [score.id] }))}
            >
              Nouvelle collection…
            </MenuItem>
          </MenuSubContent>
        </MenuSub>
        {collection && (
          <MenuItem icon={<FolderMinus {...icon} />} onSelect={() => toggleCollection(collection.id, false)}>
            Retirer de la collection
          </MenuItem>
        )}
        <MenuItem icon={<Download {...icon} />} onSelect={download}>
          Télécharger l’original
        </MenuItem>
        <MenuSeparator />
        <MenuItem icon={<Trash2 {...icon} />} onSelect={withDialog(() => dialogs.deleteScore(score))}>
          Supprimer…
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}

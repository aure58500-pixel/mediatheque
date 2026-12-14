import {
  Bookmark,
  Download,
  FolderPlus,
  ListEnd,
  ListMusic,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Play,
  Star,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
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
import { usePlayer } from '@/features/player/context'
import { downloadOriginal } from '@/lib/cloud/files'
import { useCloud, useLibrary } from '@/lib/cloud/context'
import { useMediaActions } from '@/lib/media/hooks'
import type { MediaItem } from '@/lib/media/types'
import { EditMediaDialog } from './EditMediaDialog'
import { useOpenMedia } from './open'

interface MediaMenuProps {
  item: MediaItem
  className?: string
  /** Music queue context (album, playlist…) for “play”. */
  queue?: MediaItem[]
  /** Extra entries, e.g. “Retirer de la playlist”. */
  extra?: React.ReactNode
}

export function MediaMenu({ item, className, queue, extra }: MediaMenuProps) {
  const [editing, setEditing] = useState(false)
  const { toggleFavorite, toggleWatchlist, trash } = useMediaActions()
  const open = useOpenMedia()
  const player = usePlayer()
  const { repo } = useCloud()
  const { collections, playlists } = useLibrary()
  const music = item.kind === 'music'

  return (
    <>
      <Menu modal={false}>
        <MenuTrigger asChild>
          <IconButton
            label={`Actions pour « ${item.title} »`}
            size="sm"
            noTooltip
            icon={<MoreHorizontal size={17} strokeWidth={1.5} />}
            className={className}
            onClick={(event) => event.stopPropagation()}
          />
        </MenuTrigger>
        <MenuContent onClick={(event) => event.stopPropagation()}>
          <MenuItem icon={<Play size={16} strokeWidth={1.5} />} onSelect={() => open(item, { queue, play: true })}>
            {music ? 'Écouter' : item.kind === 'ebook' || item.kind === 'document' || item.kind === 'score' ? 'Ouvrir' : 'Lire'}
          </MenuItem>
          {music && (
            <>
              <MenuItem icon={<ListEnd size={16} strokeWidth={1.5} />} onSelect={() => player.addToQueue([item], true)}>
                Lire ensuite
              </MenuItem>
              <MenuItem icon={<ListPlus size={16} strokeWidth={1.5} />} onSelect={() => player.addToQueue([item])}>
                Ajouter à la file d’attente
              </MenuItem>
              <MenuSub>
                <MenuSubTrigger icon={<ListMusic size={16} strokeWidth={1.5} />}>Ajouter à une playlist</MenuSubTrigger>
                <MenuSubContent>
                  {playlists.length === 0 && <MenuItem disabled>Aucune playlist</MenuItem>}
                  {playlists.map((playlist) => (
                    <MenuItem
                      key={playlist.id}
                      onSelect={() => {
                        if (playlist.itemIds.includes(item.id)) return toast.message('Déjà dans cette playlist')
                        void repo
                          .savePlaylist({ ...playlist, itemIds: [...playlist.itemIds, item.id] })
                          .then(() => toast.success(`Ajouté à « ${playlist.name} »`))
                      }}
                    >
                      {playlist.name}
                    </MenuItem>
                  ))}
                </MenuSubContent>
              </MenuSub>
            </>
          )}
          <MenuSeparator />
          <MenuItem icon={<Star size={16} strokeWidth={1.5} />} onSelect={() => void toggleFavorite(item)}>
            {item.favoritedAt ? 'Retirer des favoris' : 'Ajouter aux favoris'}
          </MenuItem>
          {(item.kind === 'movie' || item.kind === 'episode' || item.kind === 'video') && (
            <MenuItem icon={<Bookmark size={16} strokeWidth={1.5} />} onSelect={() => void toggleWatchlist(item)}>
              {item.watchlistAt ? 'Retirer de « À regarder »' : 'Ajouter à « À regarder »'}
            </MenuItem>
          )}
          {!music && (
            <MenuSub>
              <MenuSubTrigger icon={<FolderPlus size={16} strokeWidth={1.5} />}>Collections</MenuSubTrigger>
              <MenuSubContent>
                {collections.length === 0 && <MenuItem disabled>Aucune collection</MenuItem>}
                {collections.map((collection) => (
                  <MenuCheckboxItem
                    key={collection.id}
                    checked={item.collectionIds.includes(collection.id)}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) => void repo.setCollectionMembership(collection.id, [item.id], checked)}
                  >
                    {collection.name}
                  </MenuCheckboxItem>
                ))}
              </MenuSubContent>
            </MenuSub>
          )}
          <MenuItem icon={<Pencil size={16} strokeWidth={1.5} />} onSelect={() => setEditing(true)}>
            Modifier les informations
          </MenuItem>
          <MenuItem
            icon={<Download size={16} strokeWidth={1.5} />}
            onSelect={() => void downloadOriginal(item.id).catch(() => toast.error('Téléchargement impossible pour le moment.'))}
          >
            Télécharger l’original
          </MenuItem>
          {extra}
          <MenuSeparator />
          <MenuItem icon={<Trash2 size={16} strokeWidth={1.5} />} onSelect={() => void trash([item])}>
            Mettre à la corbeille
          </MenuItem>
        </MenuContent>
      </Menu>
      {editing && <EditMediaDialog item={item} open={editing} onOpenChange={setEditing} />}
    </>
  )
}

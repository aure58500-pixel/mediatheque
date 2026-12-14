/** Universal favourites, global search and trash (cloud mode). */
import { RotateCcw, Search, Star, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/Dialog'
import { SearchField } from '@/components/ui/Field'
import { MediaShelf } from '@/features/media/MediaCard'
import { MediaThumb } from '@/features/media/MediaThumb'
import { formatBytes, formatRelative } from '@/lib/format'
import { useDocumentTitle } from '@/lib/hooks'
import { useLiveMedia, useMediaActions, useTrash } from '@/lib/media/hooks'
import { KINDS, KIND_ORDER } from '@/lib/media/kinds'
import type { MediaItem } from '@/lib/media/types'
import { matchesQuery } from '@/lib/text'
import { searchFields } from './search'

function groupByKind(items: MediaItem[]) {
  return KIND_ORDER.map((kind) => ({ kind, items: items.filter((item) => item.kind === kind) })).filter((group) => group.items.length > 0)
}

export function CloudFavoritesPage() {
  useDocumentTitle('Favoris')
  const all = useLiveMedia()
  const favorites = useMemo(() => all.filter((item) => item.favoritedAt !== null).sort((a, b) => (b.favoritedAt ?? 0) - (a.favoritedAt ?? 0)), [all])
  return (
    <div className="space-y-10">
      <PageHeader title="Favoris" subtitle={favorites.length ? `${favorites.length} favori${favorites.length > 1 ? 's' : ''}` : undefined} />
      {favorites.length === 0 ? (
        <EmptyState size="lg" icon={<Star strokeWidth={1.5} />} title="Aucun favori" description="Touchez l’étoile d’un film, d’un album, d’un livre ou d’une photo pour le retrouver ici." />
      ) : (
        groupByKind(favorites).map((group) => <MediaShelf key={group.kind} title={KINDS[group.kind].label} items={group.items} />)
      )}
    </div>
  )
}

export function SearchPage() {
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  useDocumentTitle(query ? `Recherche : ${query}` : 'Recherche')
  const all = useLiveMedia()
  const results = useMemo(() => (query.trim().length > 0 ? all.filter((item) => matchesQuery(query, searchFields(item))) : []), [all, query])
  return (
    <div className="space-y-10">
      <PageHeader title="Recherche" />
      <SearchField
        size="lg"
        autoFocus
        label="Rechercher dans la médiathèque"
        placeholder="Film, série, artiste, album, livre, document…"
        value={query}
        onValueChange={(value) => setParams(value ? { q: value } : {}, { replace: true })}
        className="max-w-2xl"
      />
      {query.trim() && results.length === 0 && <EmptyState icon={<Search strokeWidth={1.5} />} title="Aucun résultat" description={`Rien ne correspond à « ${query.trim()} ».`} />}
      {groupByKind(results).map((group) => (
        <MediaShelf key={group.kind} title={`${KINDS[group.kind].label} · ${group.items.length}`} items={group.items} />
      ))}
    </div>
  )
}

/** Trash: restorable for 30 days, then purged with its files. */
export function TrashPage() {
  useDocumentTitle('Corbeille')
  const items = useTrash()
  const { restore, purge } = useMediaActions()
  const [confirm, setConfirm] = useState<MediaItem[] | null>(null)
  const total = items.reduce((sum, item) => sum + item.file.size, 0)

  return (
    <div className="space-y-8">
      <PageHeader
        title="Corbeille"
        subtitle={items.length ? `${items.length} élément${items.length > 1 ? 's' : ''} · ${formatBytes(total)} · suppression définitive après 30 jours` : 'Les éléments supprimés restent ici 30 jours.'}
        actions={
          items.length > 0 && (
            <>
              <Button variant="secondary" onClick={() => void restore(items)}>
                <RotateCcw size={16} strokeWidth={1.5} /> Tout restaurer
              </Button>
              <Button onClick={() => setConfirm(items)}>
                <Trash2 size={16} strokeWidth={1.5} /> Vider la corbeille
              </Button>
            </>
          )
        }
      />
      {items.length === 0 ? (
        <EmptyState size="lg" icon={<Trash2 strokeWidth={1.5} />} title="La corbeille est vide" />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((item) => (
            <li key={item.id} className="flex items-center gap-4 py-3">
              <MediaThumb item={item} shape="square" className="size-12 shrink-0 rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium">{item.title}</p>
                <p className="truncate text-[13px] text-fg-2">
                  {KINDS[item.kind].singular} · {formatBytes(item.file.size)}
                  {item.deletedAt ? ` · supprimé ${formatRelative(item.deletedAt).toLowerCase()}` : ''}
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => void restore([item])}>
                Restaurer
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirm([item])}>
                Supprimer
              </Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm && confirm.length > 1 ? `Supprimer définitivement ${confirm.length} éléments ?` : 'Supprimer définitivement ?'}
        description="Les fichiers sont effacés de Google Cloud Storage. Cette action est irréversible (au-delà de la protection de 7 jours du stockage)."
        confirmLabel="Supprimer définitivement"
        onConfirm={() => {
          if (confirm) void purge(confirm)
          setConfirm(null)
        }}
      />
    </div>
  )
}

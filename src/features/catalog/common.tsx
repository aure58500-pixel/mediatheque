import { ArrowRight, Plus } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { SearchField, SelectField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Feedback'
import { useMediaImport } from '@/features/media-import/context'
import { MediaGrid } from '@/features/media/MediaCard'
import { useLibrary } from '@/lib/cloud/context'
import { useDocumentTitle, useSlashToFocus } from '@/lib/hooks'
import { useLiveMedia } from '@/lib/media/hooks'
import { KINDS } from '@/lib/media/kinds'
import type { MediaItem } from '@/lib/media/types'
import { matchesQuery } from '@/lib/text'
import { searchFields, SORT_LABELS, sortMedia, type SortKey } from './search'
import type { MediaKind } from '@/shared/kinds'

export function SeeAll({ to, label = 'Tout voir' }: { to: string; label?: string }) {
  return (
    <Link to={to} className="group inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] font-medium text-fg-2 transition-colors hover:text-fg">
      {label}
      <ArrowRight size={14} strokeWidth={1.75} className="transition-transform duration-200 group-hover:translate-x-0.5" />
    </Link>
  )
}

export function ShelfHint({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-dashed border-line-strong px-5 py-5 text-sm text-fg-2">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-subtle text-fg-3">{icon}</span>
      {children}
    </div>
  )
}

export function LoadingBlock({ label = 'Chargement de la médiathèque' }: { label?: string }) {
  return (
    <div className="flex justify-center py-20 text-fg-3">
      <Spinner label={label} />
    </div>
  )
}

interface CategoryPageProps {
  kind: MediaKind
  /** Optional segmented filter (e.g. “À regarder”). */
  tabs?: Array<{ value: string; label: string; filter: (item: MediaItem) => boolean }>
  intro?: string
}

/** Generic category page: count, search, sort, genre filter, grid. */
export function CategoryPage({ kind, tabs, intro }: CategoryPageProps) {
  const info = KINDS[kind]
  useDocumentTitle(info.label)
  const { status } = useLibrary()
  const items = useLiveMedia(kind)
  const { browseFiles } = useMediaImport()
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const sort = (params.get('tri') as SortKey | null) ?? 'added'
  const genre = params.get('genre')
  const tab = params.get('vue') ?? tabs?.[0]?.value ?? ''
  const searchRef = useRef<HTMLInputElement>(null)
  useSlashToFocus(searchRef)
  const [genresOpen, setGenresOpen] = useState(false)

  const set = (key: string, value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const genres = useMemo(() => {
    const counts = new Map<string, number>()
    for (const item of items) for (const entry of item.genres ?? []) counts.set(entry, (counts.get(entry) ?? 0) + 1)
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
  }, [items])

  const visible = useMemo(() => {
    const activeTab = tabs?.find((entry) => entry.value === tab)
    const filtered = items.filter(
      (item) => (!activeTab || activeTab.filter(item)) && (!genre || item.genres?.includes(genre)) && (!query.trim() || matchesQuery(query, searchFields(item))),
    )
    return sortMedia(filtered, sort)
  }, [genre, items, query, sort, tab, tabs])

  const Icon = info.icon

  return (
    <div className="space-y-8">
      <PageHeader
        title={info.label}
        subtitle={items.length ? `${items.length} élément${items.length > 1 ? 's' : ''}` : intro}
        actions={
          <Button onClick={() => browseFiles(kind)}>
            <Plus size={17} strokeWidth={1.75} />
            Importer
          </Button>
        }
      />
      {status === 'loading' && items.length === 0 ? (
        <LoadingBlock />
      ) : items.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<Icon strokeWidth={1.5} />}
          title={`Aucun élément dans ${info.label.toLowerCase()}`}
          description={intro ?? 'Importez vos fichiers : ils sont envoyés directement dans votre espace privé.'}
          actions={<Button onClick={() => browseFiles(kind)}>Importer</Button>}
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <SearchField
              ref={searchRef}
              label={`Rechercher dans ${info.label.toLowerCase()}`}
              placeholder="Rechercher"
              shortcutHint="/"
              value={query}
              onValueChange={(value) => set('q', value || null)}
              className="sm:max-w-sm sm:flex-1"
            />
            <SelectField label="Trier" hideLabel value={sort} onChange={(event) => set('tri', event.target.value === 'added' ? null : event.target.value)} containerClassName="sm:w-56">
              {(Object.keys(SORT_LABELS) as SortKey[]).map((key) => (
                <option key={key} value={key}>
                  {SORT_LABELS[key]}
                </option>
              ))}
            </SelectField>
          </div>
          {(tabs || genres.length > 0) && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filtres">
              {tabs?.map((entry) => (
                <button
                  key={entry.value}
                  type="button"
                  onClick={() => set('vue', entry.value === tabs[0].value ? null : entry.value)}
                  aria-pressed={tab === entry.value}
                  className="h-8 rounded-full px-3.5 text-[13px] font-medium text-fg-2 ring-1 ring-line-strong ring-inset transition-colors hover:text-fg aria-pressed:bg-fg aria-pressed:text-canvas aria-pressed:ring-fg"
                >
                  {entry.label}
                </button>
              ))}
              {tabs && genres.length > 0 && <span className="mx-1 h-5 w-px bg-line-strong" aria-hidden />}
              {(genresOpen ? genres : genres.slice(0, 8)).map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={genre === name}
                  onClick={() => set('genre', genre === name ? null : name)}
                  className="h-8 rounded-full px-3.5 text-[13px] text-fg-2 ring-1 ring-line ring-inset transition-colors hover:text-fg aria-pressed:bg-subtle aria-pressed:font-medium aria-pressed:text-fg aria-pressed:ring-line-strong"
                >
                  {name}
                </button>
              ))}
              {genres.length > 8 && (
                <button type="button" onClick={() => setGenresOpen((value) => !value)} className="h-8 px-2 text-[13px] font-medium text-fg-2 hover:text-fg">
                  {genresOpen ? 'Moins' : `+${genres.length - 8}`}
                </button>
              )}
            </div>
          )}
          {visible.length === 0 ? (
            <p className="py-16 text-center text-[15px] text-fg-2">Aucun résultat.</p>
          ) : (
            <MediaGrid items={visible} shape={info.shape} queue={kind === 'music' ? visible : undefined} />
          )}
        </>
      )}
    </div>
  )
}

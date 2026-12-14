import { ArrowUpDown, ListFilter, X } from 'lucide-react'
import type { RefObject } from 'react'
import { Button } from '@/components/ui/Button'
import { SearchField } from '@/components/ui/Field'
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuLabel,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '@/components/ui/Menu'
import { SORT_OPTIONS, type ScoreFilters } from '@/features/scores/filters'
import { ViewToggle } from '@/features/scores/ViewToggle'
import type { SortKey } from '@/lib/settings/store'
import type { Collection, ScoreKind } from '@/lib/storage/types'

interface LibraryToolbarProps {
  filters: ScoreFilters
  sort: SortKey
  collections: Collection[]
  searchRef: RefObject<HTMLInputElement | null>
  onQueryChange: (query: string) => void
  onSortChange: (sort: SortKey) => void
  onCollectionChange: (id: string | null) => void
  onFavoritesOnlyChange: (value: boolean) => void
  onKindChange: (kind: ScoreKind | null) => void
  onReset: () => void
}

export function LibraryToolbar({
  filters,
  sort,
  collections,
  searchRef,
  onQueryChange,
  onSortChange,
  onCollectionChange,
  onFavoritesOnlyChange,
  onKindChange,
  onReset,
}: LibraryToolbarProps) {
  const activeCount = Number(filters.favoritesOnly) + Number(filters.kind !== null) + Number(filters.collectionId !== null)
  const activeCollection = collections.find((collection) => collection.id === filters.collectionId)
  const sortLabel = SORT_OPTIONS.find((option) => option.value === sort)?.label

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          ref={searchRef}
          label="Rechercher dans la bibliothèque"
          placeholder="Rechercher"
          shortcutHint="/"
          value={filters.query}
          onValueChange={onQueryChange}
          className="w-full sm:w-auto sm:max-w-sm sm:flex-1"
        />

        <div className="flex flex-1 items-center gap-2 sm:flex-none">
          <Menu modal={false}>
            <MenuTrigger asChild>
              <Button variant="secondary" className="gap-2">
                <ListFilter size={16} strokeWidth={1.5} />
                Filtrer
                {activeCount > 0 && (
                  <span className="flex size-5 items-center justify-center rounded-full bg-fg text-[11px] text-canvas tabular">
                    {activeCount}
                  </span>
                )}
              </Button>
            </MenuTrigger>
            <MenuContent align="start" className="w-64">
              <MenuCheckboxItem
                checked={filters.favoritesOnly}
                onCheckedChange={(checked) => onFavoritesOnlyChange(checked === true)}
                onSelect={(event) => event.preventDefault()}
              >
                Favoris uniquement
              </MenuCheckboxItem>
              <MenuSeparator />
              <MenuLabel>Type de fichier</MenuLabel>
              <MenuRadioGroup
                value={filters.kind ?? 'all'}
                onValueChange={(value) => onKindChange(value === 'all' ? null : (value as ScoreKind))}
              >
                <MenuRadioItem value="all" onSelect={(event) => event.preventDefault()}>
                  Tous
                </MenuRadioItem>
                <MenuRadioItem value="pdf" onSelect={(event) => event.preventDefault()}>
                  PDF
                </MenuRadioItem>
                <MenuRadioItem value="image" onSelect={(event) => event.preventDefault()}>
                  Images
                </MenuRadioItem>
              </MenuRadioGroup>
              {collections.length > 0 && (
                <>
                  <MenuSeparator />
                  <MenuLabel>Collection</MenuLabel>
                  <div className="max-h-56 overflow-y-auto">
                    <MenuRadioGroup
                      value={filters.collectionId ?? 'all'}
                      onValueChange={(value) => onCollectionChange(value === 'all' ? null : value)}
                    >
                      <MenuRadioItem value="all" onSelect={(event) => event.preventDefault()}>
                        Toutes les collections
                      </MenuRadioItem>
                      {collections.map((collection) => (
                        <MenuRadioItem
                          key={collection.id}
                          value={collection.id}
                          onSelect={(event) => event.preventDefault()}
                        >
                          {collection.name}
                        </MenuRadioItem>
                      ))}
                    </MenuRadioGroup>
                  </div>
                </>
              )}
              {activeCount > 0 && (
                <>
                  <MenuSeparator />
                  <MenuItem onSelect={onReset}>Réinitialiser les filtres</MenuItem>
                </>
              )}
            </MenuContent>
          </Menu>

          <Menu modal={false}>
            <MenuTrigger asChild>
              <Button variant="secondary" className="min-w-0 gap-2" aria-label={`Trier : ${sortLabel}`}>
                <ArrowUpDown size={16} strokeWidth={1.5} />
                <span className="truncate max-sm:hidden">{sortLabel}</span>
                <span className="sm:hidden">Trier</span>
              </Button>
            </MenuTrigger>
            <MenuContent align="start" className="w-60">
              <MenuLabel>Trier par</MenuLabel>
              <MenuRadioGroup value={sort} onValueChange={(value) => onSortChange(value as SortKey)}>
                {SORT_OPTIONS.map((option) => (
                  <MenuRadioItem key={option.value} value={option.value}>
                    {option.label}
                  </MenuRadioItem>
                ))}
              </MenuRadioGroup>
            </MenuContent>
          </Menu>

          <div className="ml-auto">
            <ViewToggle />
          </div>
        </div>
      </div>

      {activeCount > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Filtres actifs">
          {filters.favoritesOnly && <Chip label="Favoris" onRemove={() => onFavoritesOnlyChange(false)} />}
          {filters.kind && (
            <Chip label={filters.kind === 'pdf' ? 'PDF' : 'Images'} onRemove={() => onKindChange(null)} />
          )}
          {filters.collectionId && (
            <Chip label={activeCollection?.name ?? 'Collection'} onRemove={() => onCollectionChange(null)} />
          )}
        </ul>
      )}
    </div>
  )
}

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Retirer le filtre ${label}`}
        className="inline-flex h-7 items-center gap-1.5 rounded-full bg-subtle pr-2 pl-3 text-[13px] font-medium text-fg ring-1 ring-line ring-inset transition-colors hover:bg-muted"
      >
        {label}
        <X size={13} strokeWidth={1.75} className="text-fg-2" />
      </button>
    </li>
  )
}

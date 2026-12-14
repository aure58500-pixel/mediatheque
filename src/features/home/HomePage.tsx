import { ArrowRight, BookOpenText, Search, Star, Upload } from 'lucide-react'
import { m } from 'motion/react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '@/components/ui/Button'
import { SearchField } from '@/components/ui/Field'
import { Spinner } from '@/components/ui/Feedback'
import { DropZone } from '@/features/import/DropZone'
import { useImport } from '@/features/import/context'
import { EMPTY_FILTERS, filterScores, sortScores } from '@/features/scores/filters'
import { ScoreRow } from '@/features/scores/ScoreRow'
import { Shelf } from '@/features/scores/Shelf'
import { useScores } from '@/lib/data/scores'
import { formatLongDate, formatScoreCount } from '@/lib/format'
import { useDocumentTitle, useMediaQuery, useSlashToFocus } from '@/lib/hooks'

const SHELF_SIZE = 12
const SEARCH_PREVIEW = 8

function greeting(date: Date) {
  const hour = date.getHours()
  return hour >= 5 && hour < 18 ? 'Bonjour' : 'Bonsoir'
}

export function HomePage() {
  useDocumentTitle(null)
  const navigate = useNavigate()
  const { data: scores = [], isPending } = useScores()
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  useSlashToFocus(searchRef)
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)')
  const [now] = useState(() => new Date())

  const shelves = useMemo(() => {
    const opened = sortScores(
      scores.filter((score) => score.lastOpenedAt !== null),
      'opened',
    ).slice(0, SHELF_SIZE)
    const added = sortScores(scores, 'added').slice(0, SHELF_SIZE)
    const favorites = scores
      .filter((score) => score.favoritedAt !== null)
      .sort((a, b) => (b.favoritedAt ?? 0) - (a.favoritedAt ?? 0))
    return { opened, added, favorites }
  }, [scores])

  const results = useMemo(
    () => (query.trim() ? sortScores(filterScores(scores, { ...EMPTY_FILTERS, query }), 'title') : []),
    [scores, query],
  )

  const favoriteCount = shelves.favorites.length

  return (
    <div className="space-y-12 sm:space-y-14">
      <header>
        <p className="text-[13px] text-fg-3">{formatLongDate(now.getTime())}</p>
        <h1 className="mt-1.5 text-[34px] leading-none font-semibold tracking-[-0.035em] text-fg sm:text-[44px]">
          {greeting(now)}
        </h1>
        {scores.length > 0 && (
          <p className="mt-3 text-[15px] text-fg-2">
            {formatScoreCount(scores.length)}
            {favoriteCount > 0 && ` · ${favoriteCount} favori${favoriteCount > 1 ? 's' : ''}`}
          </p>
        )}
      </header>

      {(scores.length > 0 || query) && (
        <SearchField
          ref={searchRef}
          size="lg"
          label="Rechercher une partition"
          placeholder="Rechercher un titre ou un artiste"
          shortcutHint="/"
          value={query}
          onValueChange={setQuery}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && results[0]) navigate(`/partition/${results[0].id}`)
          }}
          className="max-w-2xl"
        />
      )}

      {isPending ? (
        <div className="flex justify-center py-20 text-fg-3">
          <Spinner label="Chargement de la bibliothèque" />
        </div>
      ) : query.trim() ? (
        <SearchResults query={query} results={results} />
      ) : scores.length === 0 ? (
        <Welcome />
      ) : (
        <>
          <Shelf
            title="Reprendre la lecture"
            scores={shelves.opened}
            showProgress
            empty={<ShelfHint icon={<BookOpenText size={18} strokeWidth={1.5} />}>Les partitions que vous ouvrez apparaîtront ici, avec votre progression.</ShelfHint>}
          />
          <Shelf
            title="Ajoutées récemment"
            scores={shelves.added}
            action={<SeeAll to="/bibliotheque?tri=added" />}
          />
          <Shelf
            title="Favoris"
            scores={shelves.favorites.slice(0, SHELF_SIZE)}
            action={favoriteCount > 0 ? <SeeAll to="/favoris" /> : undefined}
            empty={
              <ShelfHint icon={<Star size={18} strokeWidth={1.5} />}>
                {finePointer ? 'Cliquez' : 'Touchez'} l’étoile d’une partition pour la retrouver ici.
              </ShelfHint>
            }
          />
          <QuickImport />
        </>
      )}
    </div>
  )
}

function SeeAll({ to }: { to: string }) {
  return (
    <Link
      to={to}
      className="group inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[13px] font-medium text-fg-2 transition-colors hover:text-fg"
    >
      Tout voir
      <ArrowRight size={14} strokeWidth={1.75} className="transition-transform duration-200 group-hover:translate-x-0.5" />
    </Link>
  )
}

function ShelfHint({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-dashed border-line-strong px-5 py-5 text-sm text-fg-2">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-subtle text-fg-3">{icon}</span>
      {children}
    </div>
  )
}

function QuickImport() {
  const { browseFiles } = useImport()
  const finePointer = useMediaQuery('(hover: hover) and (pointer: fine)')
  return (
    <section
      aria-label="Importer"
      className="flex flex-col items-start gap-5 rounded-2xl bg-surface px-6 py-6 ring-1 ring-line ring-inset sm:flex-row sm:items-center sm:px-7"
    >
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-canvas text-fg ring-1 ring-line ring-inset">
        <Upload size={19} strokeWidth={1.5} />
      </span>
      <div className="min-w-0 flex-1">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Importer des partitions</h2>
        <p className="mt-1 text-sm text-fg-2">
          {finePointer
            ? 'Déposez des PDF ou des images n’importe où dans la fenêtre, ou choisissez-les.'
            : 'Ajoutez des PDF ou des photos de vos partitions.'}
        </p>
      </div>
      <Button variant="secondary" onClick={() => browseFiles()}>
        Choisir des fichiers
      </Button>
    </section>
  )
}

function Welcome() {
  const { browseFiles } = useImport()
  return (
    <m.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      aria-label="Bienvenue"
      className="max-w-3xl"
    >
      <h2 className="text-xl font-semibold tracking-[-0.02em]">Votre bibliothèque est vide</h2>
      <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-fg-2">
        Importez vos partitions et tablatures pour les retrouver ici et les lire en jouant. Elles restent
        enregistrées sur cet appareil, même après avoir fermé la page.
      </p>
      <DropZone onBrowse={() => browseFiles()} className="mt-8 py-16" />
    </m.section>
  )
}

function SearchResults({ query, results }: { query: string; results: ReturnType<typeof sortScores> }) {
  if (results.length === 0) {
    return (
      <div className="flex flex-col items-center py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-full ring-1 ring-line-strong ring-inset text-fg-3">
          <Search size={20} strokeWidth={1.5} />
        </span>
        <p className="mt-5 text-[15px] font-medium">Aucun résultat pour « {query.trim()} »</p>
        <p className="mt-1 text-sm text-fg-2">Vérifiez l’orthographe ou essayez le nom de l’artiste.</p>
      </div>
    )
  }
  return (
    <section aria-label="Résultats de recherche">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">
          {results.length} résultat{results.length > 1 ? 's' : ''}
        </h2>
        {results.length > SEARCH_PREVIEW && (
          <Link
            to={`/bibliotheque?q=${encodeURIComponent(query.trim())}`}
            className="text-[13px] font-medium text-fg-2 hover:text-fg"
          >
            Tout afficher dans la bibliothèque
          </Link>
        )}
      </div>
      <ul className="-mx-3">
        {results.slice(0, SEARCH_PREVIEW).map((score) => (
          <ScoreRow key={score.id} score={score} />
        ))}
      </ul>
    </section>
  )
}

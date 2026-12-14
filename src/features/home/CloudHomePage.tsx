import { Clock, Star, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Button } from '@/components/ui/Button'
import { SearchField } from '@/components/ui/Field'
import { LoadingBlock, SeeAll, ShelfHint } from '@/features/catalog/common'
import { useMediaImport } from '@/features/media-import/context'
import { MediaShelf } from '@/features/media/MediaCard'
import { useCloud, useLibrary } from '@/lib/cloud/context'
import { formatBytes, formatLongDate, formatRuntime } from '@/lib/format'
import { useDocumentTitle, useSlashToFocus } from '@/lib/hooks'
import { useContinueItems, useLiveMedia, useRecentlyAdded } from '@/lib/media/hooks'
import { KINDS, KIND_ORDER } from '@/lib/media/kinds'

function greeting(date: Date) {
  const hour = date.getHours()
  return hour >= 5 && hour < 18 ? 'Bonjour' : 'Bonsoir'
}

export function CloudHomePage() {
  useDocumentTitle(null)
  const navigate = useNavigate()
  const { status, profile, series } = useLibrary()
  const { user } = useCloud()
  const all = useLiveMedia()
  const continueItems = useContinueItems()
  const recent = useRecentlyAdded(undefined, 18)
  const { browseFiles } = useMediaImport()
  const [query, setQuery] = useState('')
  const [now] = useState(() => new Date())
  const searchRef = useRef<HTMLInputElement>(null)
  useSlashToFocus(searchRef)

  const counts = useMemo(() => {
    const result = new Map<string, number>()
    for (const item of all) result.set(item.kind, (result.get(item.kind) ?? 0) + 1)
    return result
  }, [all])
  const favorites = useMemo(() => all.filter((item) => item.favoritedAt !== null).sort((a, b) => (b.favoritedAt ?? 0) - (a.favoritedAt ?? 0)).slice(0, 18), [all])
  // The Google account name is known at once; the profile document may still be loading.
  const firstName = (profile?.displayName ?? user.displayName)?.split(' ')[0]

  return (
    <div className="space-y-12 sm:space-y-14">
      <header>
        <p className="text-[13px] text-fg-3">{formatLongDate(now.getTime())}</p>
        <h1 className="mt-1.5 text-[34px] leading-none font-semibold tracking-[-0.035em] text-fg sm:text-[44px]">
          {greeting(now)}
          {firstName ? `, ${firstName}` : ''}
        </h1>
        {all.length > 0 && (
          <p className="mt-3 text-[15px] text-fg-2">
            {all.length} élément{all.length > 1 ? 's' : ''}
            {profile ? ` · ${formatBytes(profile.usage.bytes)} dans votre espace` : ''}
          </p>
        )}
      </header>

      {all.length > 0 && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (query.trim()) navigate(`/recherche?q=${encodeURIComponent(query.trim())}`)
          }}
        >
          <SearchField
            ref={searchRef}
            size="lg"
            label="Rechercher dans la médiathèque"
            placeholder="Film, série, artiste, livre, document…"
            shortcutHint="/"
            value={query}
            onValueChange={setQuery}
            className="max-w-2xl"
          />
        </form>
      )}

      {status === 'loading' && all.length === 0 ? (
        <LoadingBlock />
      ) : all.length === 0 ? (
        <section className="rounded-[24px] bg-surface px-6 py-12 text-center ring-1 ring-line ring-inset sm:px-12">
          <span className="mx-auto flex size-14 items-center justify-center rounded-full bg-fg text-canvas">
            <Upload size={24} strokeWidth={1.5} />
          </span>
          <h2 className="mt-6 text-xl font-semibold tracking-[-0.02em]">Votre médiathèque est prête</h2>
          <p className="mx-auto mt-2 max-w-lg text-[15px] leading-relaxed text-fg-2">
            Films, séries, musique, livres, livres audio, partitions, photos, vidéos et documents. Glissez-déposez vos fichiers ou choisissez-les :
            ils sont envoyés directement dans votre espace privé.
          </p>
          <Button size="lg" className="mt-7" onClick={() => browseFiles(null)}>
            Importer des fichiers
          </Button>
        </section>
      ) : (
        <>
          <MediaShelf
            title="Reprendre"
            items={continueItems}
            meta={(item) => (item.progress && item.progress.duration && item.kind !== 'ebook' ? `Reste ${formatRuntime(item.progress.duration - item.progress.position)}` : undefined)}
            empty={<ShelfHint icon={<Clock size={18} strokeWidth={1.5} />}>Les films, épisodes, livres et livres audio commencés apparaîtront ici, sur tous vos appareils.</ShelfHint>}
          />
          <section aria-label="Catégories">
            <h2 className="mb-4 text-[17px] font-semibold tracking-[-0.015em]">Catégories</h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {KIND_ORDER.map((kind) => {
                const info = KINDS[kind]
                const Icon = info.icon
                const count = kind === 'episode' ? series.length : (counts.get(kind) ?? 0)
                return (
                  <li key={kind}>
                    <Link to={info.route} className="flex h-full flex-col gap-6 rounded-2xl bg-surface p-4 ring-1 ring-line ring-inset transition-colors hover:bg-subtle">
                      <Icon size={20} strokeWidth={1.5} className="text-fg-2" />
                      <span>
                        <span className="block text-[15px] font-medium">{info.label}</span>
                        <span className="block text-[13px] text-fg-3 tabular">{count === 0 ? 'Vide' : `${count} ${kind === 'episode' ? `série${count > 1 ? 's' : ''}` : count > 1 ? 'éléments' : 'élément'}`}</span>
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </section>
          <MediaShelf title="Ajoutés récemment" items={recent} />
          <MediaShelf
            title="Favoris"
            items={favorites}
            action={favorites.length > 0 ? <SeeAll to="/favoris" /> : undefined}
            empty={<ShelfHint icon={<Star size={18} strokeWidth={1.5} />}>Touchez l’étoile d’un élément pour le retrouver ici.</ShelfHint>}
          />
        </>
      )}
    </div>
  )
}

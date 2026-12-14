import { Bookmark, BookmarkCheck, ChevronLeft, Download, Pencil, Play, Plus, RotateCcw, Star, Trash2, Tv, Wand2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button } from '@/components/ui/Button'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useMediaImport } from '@/features/media-import/context'
import { MediaGrid } from '@/features/media/MediaCard'
import { progressFraction } from '@/features/media/meta'
import { EditMediaDialog } from '@/features/media/EditMediaDialog'
import { MediaMenu } from '@/features/media/MediaMenu'
import { MediaThumb } from '@/features/media/MediaThumb'
import { usePlayer } from '@/features/player/context'
import { ConversionDialog } from '@/features/video/ConversionDialog'
import { cn } from '@/lib/cn'
import { downloadOriginal } from '@/lib/cloud/files'
import { useLibrary } from '@/lib/cloud/context'
import { collator, formatBytes, formatClock, formatRuntime } from '@/lib/format'
import { useDocumentTitle } from '@/lib/hooks'
import { useLiveMedia, useMediaActions, useMediaItem, useMediaThumbnail } from '@/lib/media/hooks'
import { languageLabel } from '@/lib/media/names'
import type { MediaItem, Series } from '@/lib/media/types'
import { LoadingBlock } from './common'

function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex items-center gap-1 text-[13px] font-medium text-fg-2 hover:text-fg">
      <ChevronLeft size={16} strokeWidth={1.75} />
      {label}
    </Link>
  )
}

function channelsLabel(channels: number | undefined): string | null {
  if (!channels) return null
  if (channels === 1) return 'mono'
  if (channels === 2) return 'stéréo'
  if (channels === 6) return '5.1'
  if (channels === 8) return '7.1'
  return `${channels} canaux`
}

function remaining(item: MediaItem): string | null {
  const progress = item.progress
  if (!progress || progress.completed || !progress.duration || progress.position < 10) return null
  return `Reste ${formatRuntime(progress.duration - progress.position)}`
}

/** Films: artwork, information, resume, watchlist, subtitles, conversion. */
export function MovieDetailPage() {
  const { mediaId } = useParams()
  const item = useMediaItem(mediaId)
  const { status } = useLibrary()
  const navigate = useNavigate()
  const { toggleFavorite, toggleWatchlist, trash, update } = useMediaActions()
  const [editing, setEditing] = useState(false)
  const [converting, setConverting] = useState(false)
  const poster = useMediaThumbnail(item)
  useDocumentTitle(item?.title ?? null)

  if (!item) return status === 'loading' ? <LoadingBlock /> : <EmptyState icon={<Tv strokeWidth={1.5} />} title="Film introuvable" />
  const progress = progressFraction(item)
  const subtitles = (item.tracks?.subtitles ?? []).filter((track) => !track.embedded)
  const audio = item.tracks?.audio ?? []
  const needsConversion = item.technical?.playable === 'needs-conversion' && item.conversion?.status !== 'ready'

  return (
    <div className="space-y-8">
      <BackLink to="/films" label="Films" />
      <div className="relative overflow-hidden rounded-[24px] bg-subtle">
        {poster && <img src={poster} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-30 blur-2xl" />}
        <div className="relative flex flex-col gap-8 p-6 sm:flex-row sm:p-10">
          <MediaThumb item={item} shape="poster" eager showTitle className="w-40 shrink-0 rounded-xl shadow-float sm:w-56" />
          <div className="min-w-0 flex-1">
            <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.03em] sm:text-[40px]">{item.title}</h1>
            <p className="mt-2 text-[15px] text-fg-2">
              {[item.year, item.duration ? formatRuntime(item.duration) : null, (item.genres ?? []).join(', ') || null, item.height ? `${item.height}p` : null]
                .filter(Boolean)
                .join(' · ')}
            </p>
            {item.description && <p className="mt-5 max-w-2xl text-[15px] leading-relaxed text-pretty text-fg">{item.description}</p>}
            {progress !== null && (
              <div className="mt-5 max-w-sm">
                <div className="h-1 overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
                  <div className="h-full rounded-full bg-fg" style={{ width: `${progress * 100}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-fg-2">{remaining(item)}</p>
              </div>
            )}
            <div className="mt-6 flex flex-wrap gap-2">
              <Button size="lg" onClick={() => navigate(`/lecture/${item.id}`)}>
                <Play size={18} className="fill-current" />
                {progress !== null ? 'Reprendre' : 'Lire'}
              </Button>
              {progress !== null && (
                <Button
                  size="lg"
                  variant="secondary"
                  onClick={() => void update(item.id, { progress: { position: 0, duration: item.duration ?? 0, updatedAt: Date.now() } }).then(() => navigate(`/lecture/${item.id}`))}
                >
                  <RotateCcw size={17} strokeWidth={1.5} /> Depuis le début
                </Button>
              )}
              <Button size="lg" variant="secondary" onClick={() => void toggleWatchlist(item)} aria-pressed={Boolean(item.watchlistAt)}>
                {item.watchlistAt ? <BookmarkCheck size={17} strokeWidth={1.5} /> : <Bookmark size={17} strokeWidth={1.5} />}
                {item.watchlistAt ? 'Dans « À regarder »' : 'À regarder'}
              </Button>
              <Button size="lg" variant="secondary" onClick={() => void toggleFavorite(item)} aria-pressed={Boolean(item.favoritedAt)} aria-label={item.favoritedAt ? 'Retirer des favoris' : 'Ajouter aux favoris'}>
                <Star size={17} strokeWidth={1.5} className={cn(item.favoritedAt && 'fill-current')} />
              </Button>
            </div>
          </div>
        </div>
      </div>

      <div className="grid gap-8 lg:grid-cols-[1fr_320px]">
        <section aria-label="Informations techniques" className="space-y-4">
          {needsConversion && (
            <div className="flex flex-col gap-3 rounded-2xl p-5 ring-1 ring-line-strong ring-inset sm:flex-row sm:items-center">
              <p className="flex-1 text-sm text-fg-2">
                Ce format ({[item.technical?.container, item.technical?.videoCodec, item.technical?.audioCodec].filter(Boolean).join(' / ')}) n’est pas lisible par tous les navigateurs. Une version compatible peut être créée.
              </p>
              <Button variant="secondary" onClick={() => setConverting(true)}>
                <Wand2 size={16} /> Convertir…
              </Button>
            </div>
          )}
          {item.conversion && item.conversion.status !== 'ready' && (
            <p className="text-sm text-fg-2">Conversion : {item.conversion.status === 'failed' ? `échec (${item.conversion.error ?? 'erreur inconnue'})` : 'en cours…'}</p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-fg-3">Fichier</dt>
            <dd className="truncate">{item.file.name}</dd>
            <dt className="text-fg-3">Taille</dt>
            <dd>{formatBytes(item.file.size)}</dd>
            {item.technical?.container && (
              <>
                <dt className="text-fg-3">Format</dt>
                <dd>{[item.technical.container, item.technical.videoCodec, item.technical.audioCodec, item.technical.hdr ? 'HDR' : null].filter(Boolean).join(' · ')}</dd>
              </>
            )}
            {audio.length > 0 && (
              <>
                <dt className="text-fg-3">Audio</dt>
                <dd>{audio.map((track) => [track.language ? languageLabel(track.language) : null, track.codec, channelsLabel(track.channels)].filter(Boolean).join(' ')).join(' · ')}</dd>
              </>
            )}
            <dt className="text-fg-3">Sous-titres</dt>
            <dd>{subtitles.length ? subtitles.map((track) => track.label ?? languageLabel(track.language)).join(', ') : 'Aucun (ajoutez un fichier SRT ou VTT avec la vidéo)'}</dd>
          </dl>
        </section>
        <aside className="flex flex-wrap gap-2 lg:flex-col">
          <Button variant="secondary" onClick={() => setEditing(true)}>
            <Pencil size={16} strokeWidth={1.5} /> Modifier les informations
          </Button>
          <Button variant="secondary" onClick={() => void downloadOriginal(item.id).catch(() => toast.error('Téléchargement impossible.'))}>
            <Download size={16} strokeWidth={1.5} /> Télécharger l’original
          </Button>
          <Button variant="ghost" onClick={() => void trash([item]).then(() => navigate('/films'))}>
            <Trash2 size={16} strokeWidth={1.5} /> Mettre à la corbeille
          </Button>
        </aside>
      </div>
      {editing && <EditMediaDialog item={item} open={editing} onOpenChange={setEditing} />}
      {converting && <ConversionDialog item={item} open={converting} onOpenChange={setConverting} />}
    </div>
  )
}

// ── Series ────────────────────────────────────────────────────────────────

function useSeriesWithEpisodes() {
  const { series } = useLibrary()
  const episodes = useLiveMedia('episode')
  return useMemo(() => {
    const bySeries = new Map<string, MediaItem[]>()
    for (const episode of episodes) {
      const key = episode.seriesId ?? 'sans-serie'
      bySeries.set(key, [...(bySeries.get(key) ?? []), episode])
    }
    for (const list of bySeries.values()) list.sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0))
    return { series: [...series].sort((a, b) => collator.compare(a.title, b.title)), bySeries }
  }, [episodes, series])
}

function SeriesPoster({ series, episodes }: { series: Series; episodes: MediaItem[] }) {
  const first = episodes[0]
  const poster = useMediaThumbnail(series.posterPath ? { thumbnailPath: series.posterPath, createdAt: series.createdAt } : first)
  return (
    <Link to={`/series/${series.id}`} className="group/card block min-w-0">
      <div className="relative aspect-[2/3] overflow-hidden rounded-[10px] bg-subtle ring-1 ring-black/[0.07] transition-[transform,box-shadow] duration-300 group-hover/card:-translate-y-0.5 group-hover/card:shadow-soft dark:ring-white/[0.06]">
        {poster ? (
          <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center text-fg-3">
            <Tv size={24} strokeWidth={1.25} />
            <span className="line-clamp-3 text-[13px] font-medium text-fg-2">{series.title}</span>
          </div>
        )}
      </div>
      <h3 className="mt-3 truncate text-sm font-medium">{series.title}</h3>
      <p className="mt-0.5 text-[13px] text-fg-2">
        {episodes.length} épisode{episodes.length > 1 ? 's' : ''}
        {series.year ? ` · ${series.year}` : ''}
      </p>
    </Link>
  )
}

export function SeriesListPage() {
  useDocumentTitle('Séries')
  const { status } = useLibrary()
  const { series, bySeries } = useSeriesWithEpisodes()
  const { browseFiles } = useMediaImport()
  const orphans = bySeries.get('sans-serie') ?? []
  const visibleSeries = series.filter((entry) => (bySeries.get(entry.id) ?? []).length > 0)
  return (
    <div className="space-y-8">
      <PageHeader
        title="Séries"
        subtitle={visibleSeries.length ? `${visibleSeries.length} série${visibleSeries.length > 1 ? 's' : ''}` : undefined}
        actions={
          <Button onClick={() => browseFiles('episode')}>
            <Plus size={17} strokeWidth={1.75} /> Importer
          </Button>
        }
      />
      {status === 'loading' && series.length === 0 ? (
        <LoadingBlock />
      ) : visibleSeries.length === 0 && orphans.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<Tv strokeWidth={1.5} />}
          title="Aucune série"
          description="Importez des épisodes nommés « Série S01E02 » : ils sont regroupés par série et par saison automatiquement."
          actions={<Button onClick={() => browseFiles('episode')}>Importer des épisodes</Button>}
        />
      ) : (
        <>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-x-5 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(164px,1fr))] sm:gap-x-6">
            {visibleSeries.map((entry) => (
              <li key={entry.id}>
                <SeriesPoster series={entry} episodes={bySeries.get(entry.id) ?? []} />
              </li>
            ))}
          </ul>
          {orphans.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-[17px] font-semibold">Épisodes sans série</h2>
              <MediaGrid items={orphans} shape="landscape" />
            </section>
          )}
        </>
      )}
    </div>
  )
}

export function SeriesDetailPage() {
  const { seriesId } = useParams()
  const navigate = useNavigate()
  const { series, bySeries } = useSeriesWithEpisodes()
  const [params, setParams] = useSearchParams()
  const entry = series.find((value) => value.id === seriesId)
  const episodes = useMemo(() => (seriesId ? (bySeries.get(seriesId) ?? []) : []), [bySeries, seriesId])
  const seasons = useMemo(() => [...new Set(episodes.map((episode) => episode.season ?? 1))].sort((a, b) => a - b), [episodes])
  const season = Number(params.get('saison')) || seasons[0] || 1
  useDocumentTitle(entry?.title ?? null)

  // Next episode to watch: the one in progress, or the first not finished.
  const upNext = episodes.find((episode) => episode.progress && !episode.progress.completed && episode.progress.position > 0) ?? episodes.find((episode) => !episode.progress?.completed) ?? episodes[0]
  if (!entry) return <EmptyState icon={<Tv strokeWidth={1.5} />} title="Série introuvable" />

  return (
    <div className="space-y-8">
      <BackLink to="/series" label="Séries" />
      <PageHeader
        title={entry.title}
        subtitle={[entry.year, `${seasons.length} saison${seasons.length > 1 ? 's' : ''}`, `${episodes.length} épisode${episodes.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}
        actions={
          upNext && (
            <Button size="lg" onClick={() => navigate(`/lecture/${upNext.id}`)}>
              <Play size={18} className="fill-current" />
              {upNext.progress && !upNext.progress.completed && upNext.progress.position > 0 ? 'Reprendre' : 'Lire'} S{String(upNext.season ?? 1).padStart(2, '0')}E
              {String(upNext.episode ?? 1).padStart(2, '0')}
            </Button>
          )
        }
      />
      {entry.description && <p className="max-w-3xl text-[15px] leading-relaxed text-fg-2">{entry.description}</p>}
      {seasons.length > 1 && (
        <SegmentedControl
          label="Saison"
          value={String(season)}
          onValueChange={(value) => setParams({ saison: value }, { replace: true })}
          options={seasons.map((value) => ({ value: String(value), label: `Saison ${value}` }))}
        />
      )}
      <ol className="divide-y divide-line">
        {episodes
          .filter((episode) => (episode.season ?? 1) === season)
          .map((episode) => (
            <EpisodeRow key={episode.id} episode={episode} />
          ))}
      </ol>
    </div>
  )
}

function EpisodeRow({ episode }: { episode: MediaItem }) {
  const navigate = useNavigate()
  const progress = progressFraction(episode)
  return (
    <li className="group flex items-center gap-4 py-4">
      <button type="button" onClick={() => navigate(`/lecture/${episode.id}`)} className="relative w-40 shrink-0 overflow-hidden rounded-lg sm:w-52" aria-label={`Lire ${episode.title}`}>
        <MediaThumb item={episode} shape="landscape" className="w-full" />
        {progress !== null && (
          <div className="absolute inset-x-2 bottom-2 h-[3px] overflow-hidden rounded-full bg-black/30">
            <div className="h-full bg-white" style={{ width: `${progress * 100}%` }} />
          </div>
        )}
        {episode.progress?.completed && <span className="absolute top-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[11px] font-medium text-white">Vu</span>}
      </button>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-fg-3 tabular">Épisode {episode.episode ?? '–'}</p>
        <h3 className="truncate text-[15px] font-medium">{episode.title}</h3>
        <p className="mt-0.5 text-[13px] text-fg-2">
          {episode.duration ? formatRuntime(episode.duration) : ''}
          {remaining(episode) ? ` · ${remaining(episode)}` : ''}
        </p>
        {episode.description && <p className="mt-1 line-clamp-2 text-[13px] text-fg-2">{episode.description}</p>}
      </div>
      <MediaMenu item={episode} />
    </li>
  )
}

// ── Audiobooks ────────────────────────────────────────────────────────────

export function AudiobookPage() {
  const { mediaId } = useParams()
  const item = useMediaItem(mediaId)
  const { status } = useLibrary()
  const player = usePlayer()
  useDocumentTitle(item?.title ?? null)
  if (!item) return status === 'loading' ? <LoadingBlock /> : <EmptyState icon={<Tv strokeWidth={1.5} />} title="Livre audio introuvable" />
  const playingThis = player.current?.id === item.id
  const progress = progressFraction(item)
  const chapters = item.chapters ?? []

  return (
    <div className="space-y-8">
      <BackLink to="/livres-audio" label="Livres audio" />
      <div className="flex flex-col gap-8 sm:flex-row">
        <MediaThumb item={item} shape="square" eager className="w-48 shrink-0 rounded-2xl shadow-float sm:w-64" />
        <div className="min-w-0 flex-1">
          <h1 className="text-[30px] leading-tight font-semibold tracking-[-0.03em]">{item.title}</h1>
          <p className="mt-2 text-[15px] text-fg-2">
            {[item.author, item.narrator ? `lu par ${item.narrator}` : null, item.duration ? formatRuntime(item.duration) : null].filter(Boolean).join(' · ')}
          </p>
          {progress !== null && <p className="mt-2 text-[13px] text-fg-2">{remaining(item)}</p>}
          <div className="mt-6 flex flex-wrap gap-2">
            <Button size="lg" onClick={() => (playingThis ? player.toggle() : player.play([item]))}>
              <Play size={18} className="fill-current" />
              {playingThis && player.playing ? 'Pause' : progress !== null ? 'Reprendre' : 'Écouter'}
            </Button>
            {playingThis && (
              <Button size="lg" variant="secondary" onClick={() => player.setExpanded(true)}>
                Ouvrir le lecteur
              </Button>
            )}
          </div>
          {item.description && <p className="mt-6 max-w-2xl text-[15px] leading-relaxed text-fg-2">{item.description}</p>}
        </div>
      </div>
      {chapters.length > 0 && (
        <section aria-label="Chapitres">
          <h2 className="mb-3 text-[17px] font-semibold">Chapitres</h2>
          <ol className="divide-y divide-line">
            {chapters.map((chapter, index) => (
              <li key={`${chapter.start}-${index}`}>
                <button
                  type="button"
                  onClick={() => (playingThis ? player.seek(chapter.start) : player.play([item], 0, { startAt: chapter.start }))}
                  className="flex w-full items-center gap-4 py-3 text-left hover:text-fg"
                >
                  <span className="w-8 text-sm text-fg-3 tabular">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-[15px]">{chapter.title}</span>
                  <span className="text-sm text-fg-3 tabular">{formatClock(chapter.start)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  )
}

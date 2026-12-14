import { ArrowDown, ArrowUp, ChevronLeft, Disc3, ListMusic, Music, Pause, Play, Plus, Shuffle, Trash2, UserRound, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { Button, IconButton } from '@/components/ui/Button'
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog'
import { SearchField, TextField } from '@/components/ui/Field'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useMediaImport } from '@/features/media-import/context'
import { MediaMenu } from '@/features/media/MediaMenu'
import { MediaThumb } from '@/features/media/MediaThumb'
import { usePlayer } from '@/features/player/context'
import { cn } from '@/lib/cn'
import { useCloud, useLibrary } from '@/lib/cloud/context'
import { formatClock, formatRuntime } from '@/lib/format'
import { useDocumentTitle } from '@/lib/hooks'
import type { MediaItem, Playlist } from '@/lib/media/types'
import { matchesQuery } from '@/lib/text'
import { LoadingBlock } from '@/features/catalog/common'
import { searchFields } from '@/features/catalog/search'
import { artistOf, useMusic, type Album } from './library'

function TrackList({ tracks, showAlbum = true, numbered, extra }: { tracks: MediaItem[]; showAlbum?: boolean; numbered?: boolean; extra?: (track: MediaItem, index: number) => React.ReactNode }) {
  const player = usePlayer()
  return (
    <ol className="divide-y divide-line">
      {tracks.map((track, index) => {
        const current = player.current?.id === track.id
        return (
          <li key={track.id} className={cn('group flex items-center gap-3 py-2', current && 'font-medium')}>
            <button
              type="button"
              onClick={() => (current ? player.toggle() : player.play(tracks, index))}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-lg text-left"
              aria-label={current && player.playing ? `Pause : ${track.title}` : `Écouter ${track.title}`}
            >
              {numbered ? (
                <span className="w-7 shrink-0 text-center text-sm text-fg-3 tabular">{current && player.playing ? <Pause size={14} className="mx-auto fill-current" /> : (track.trackNumber ?? index + 1)}</span>
              ) : (
                <span className="relative size-11 shrink-0 overflow-hidden rounded-md">
                  <MediaThumb item={track} shape="square" className="size-11" />
                  <span className={cn('absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 transition-opacity group-hover:opacity-100', current && 'opacity-100')}>
                    {current && player.playing ? <Pause size={16} className="fill-current" /> : <Play size={16} className="fill-current" />}
                  </span>
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px]">{track.title}</span>
                <span className="block truncate text-[13px] font-normal text-fg-2">{[artistOf(track), showAlbum ? track.album : null].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="hidden text-[13px] font-normal text-fg-3 tabular sm:inline">{track.duration ? formatClock(track.duration) : ''}</span>
            </button>
            {extra?.(track, index)}
            <MediaMenu item={track} queue={tracks} />
          </li>
        )
      })}
    </ol>
  )
}

function PlayButtons({ tracks }: { tracks: MediaItem[] }) {
  const player = usePlayer()
  if (!tracks.length) return null
  return (
    <div className="flex gap-2">
      <Button onClick={() => player.play(tracks, 0, { shuffle: false })}>
        <Play size={16} className="fill-current" /> Écouter
      </Button>
      <Button variant="secondary" onClick={() => player.play(tracks, Math.floor(Math.random() * tracks.length), { shuffle: true })}>
        <Shuffle size={16} strokeWidth={1.75} /> Aléatoire
      </Button>
    </div>
  )
}

function AlbumCard({ album }: { album: Album }) {
  return (
    <Link to={`/musique/album/${album.key}`} className="group/card block min-w-0">
      <MediaThumb item={album.tracks[0]} shape="square" className="w-full rounded-[10px] ring-1 ring-black/[0.07] transition-[transform,box-shadow] duration-300 group-hover/card:-translate-y-0.5 group-hover/card:shadow-soft dark:ring-white/[0.06]" />
      <h3 className="mt-3 truncate text-sm font-medium">{album.title}</h3>
      <p className="mt-0.5 truncate text-[13px] text-fg-2">{[album.artist, album.year].filter(Boolean).join(' · ')}</p>
    </Link>
  )
}

function PlaylistDialog({ open, onOpenChange, playlist }: { open: boolean; onOpenChange: (open: boolean) => void; playlist?: Playlist }) {
  const { repo } = useCloud()
  const navigate = useNavigate()
  const [name, setName] = useState(playlist?.name ?? '')
  const save = async () => {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, 120)
    if (!clean) return
    const saved = await repo.savePlaylist({ id: playlist?.id, name: clean, description: playlist?.description ?? null, itemIds: playlist?.itemIds ?? [] })
    onOpenChange(false)
    if (!playlist) navigate(`/musique/playlist/${saved.id}`)
  }
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={playlist ? 'Renommer la playlist' : 'Nouvelle playlist'}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={!name.trim()} onClick={() => void save()}>
            {playlist ? 'Renommer' : 'Créer'}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <TextField label="Nom" value={name} maxLength={120} data-autofocus onChange={(event) => setName(event.target.value)} />
      </form>
    </Dialog>
  )
}

type MusicView = 'morceaux' | 'albums' | 'artistes' | 'playlists'

export function MusicPage() {
  useDocumentTitle('Musique')
  const { status, playlists } = useLibrary()
  const { tracks, albums, artists } = useMusic()
  const { browseFiles } = useMediaImport()
  const [params, setParams] = useSearchParams()
  const view = (params.get('vue') as MusicView | null) ?? 'morceaux'
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)
  const filtered = useMemo(() => (query.trim() ? tracks.filter((track) => matchesQuery(query, searchFields(track))) : tracks), [query, tracks])
  const totalDuration = tracks.reduce((sum, track) => sum + (track.duration ?? 0), 0)

  return (
    <div className="space-y-8">
      <PageHeader
        title="Musique"
        subtitle={tracks.length ? `${tracks.length} morceau${tracks.length > 1 ? 'x' : ''} · ${albums.length} album${albums.length > 1 ? 's' : ''} · ${formatRuntime(totalDuration)}` : undefined}
        actions={
          <Button onClick={() => browseFiles('music')}>
            <Plus size={17} strokeWidth={1.75} /> Importer
          </Button>
        }
      />
      {status === 'loading' && tracks.length === 0 ? (
        <LoadingBlock />
      ) : tracks.length === 0 && playlists.length === 0 ? (
        <EmptyState
          size="lg"
          icon={<Music strokeWidth={1.5} />}
          title="Aucune musique"
          description="Importez vos MP3, M4A, FLAC ou Ogg : artistes, albums, pochettes et numéros de piste sont lus dans les fichiers."
          actions={<Button onClick={() => browseFiles('music')}>Importer de la musique</Button>}
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SegmentedControl<MusicView>
              label="Affichage"
              value={view}
              onValueChange={(next) => setParams(next === 'morceaux' ? {} : { vue: next }, { replace: true })}
              options={[
                { value: 'morceaux', label: 'Morceaux' },
                { value: 'albums', label: 'Albums' },
                { value: 'artistes', label: 'Artistes' },
                { value: 'playlists', label: 'Playlists' },
              ]}
            />
            {view === 'morceaux' && <PlayButtons tracks={filtered} />}
            {view === 'playlists' && (
              <Button variant="secondary" onClick={() => setCreating(true)}>
                <Plus size={16} /> Nouvelle playlist
              </Button>
            )}
          </div>
          {view === 'morceaux' && (
            <>
              <SearchField label="Rechercher un morceau" placeholder="Titre, artiste, album" value={query} onValueChange={setQuery} className="max-w-sm" />
              <TrackList tracks={filtered} />
            </>
          )}
          {view === 'albums' && (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-5 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]">
              {albums.map((album) => (
                <li key={album.key}>
                  <AlbumCard album={album} />
                </li>
              ))}
            </ul>
          )}
          {view === 'artistes' && (
            <ul className="divide-y divide-line">
              {artists.map(([artist, artistTracks]) => (
                <li key={artist}>
                  <Link to={`/musique/artiste/${encodeURIComponent(artist)}`} className="flex items-center gap-4 py-3 hover:text-fg">
                    <span className="flex size-11 items-center justify-center overflow-hidden rounded-full bg-subtle">
                      <MediaThumb item={artistTracks[0]} shape="square" className="size-11" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{artist}</span>
                      <span className="block text-[13px] text-fg-2">
                        {artistTracks.length} morceau{artistTracks.length > 1 ? 'x' : ''}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {view === 'playlists' &&
            (playlists.length === 0 ? (
              <EmptyState icon={<ListMusic strokeWidth={1.5} />} title="Aucune playlist" description="Créez une playlist, puis ajoutez-y des morceaux depuis leur menu." />
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-5">
                {playlists.map((playlist) => (
                  <li key={playlist.id}>
                    <Link to={`/musique/playlist/${playlist.id}`} className="flex aspect-square flex-col justify-end rounded-2xl bg-subtle p-4 ring-1 ring-line transition-colors hover:bg-muted">
                      <ListMusic size={22} strokeWidth={1.5} className="mb-auto text-fg-2" />
                      <span className="truncate text-[15px] font-semibold">{playlist.name}</span>
                      <span className="text-[13px] text-fg-2">
                        {playlist.itemIds.length} morceau{playlist.itemIds.length > 1 ? 'x' : ''}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ))}
        </>
      )}
      {creating && <PlaylistDialog open={creating} onOpenChange={setCreating} />}
    </div>
  )
}

function Back() {
  return (
    <Link to="/musique" className="inline-flex items-center gap-1 text-[13px] font-medium text-fg-2 hover:text-fg">
      <ChevronLeft size={16} strokeWidth={1.75} /> Musique
    </Link>
  )
}

export function AlbumPage() {
  const { albumKey: key } = useParams()
  const { albums } = useMusic()
  const album = albums.find((entry) => entry.key === encodeURIComponent(decodeURIComponent(key ?? '')))
  useDocumentTitle(album?.title ?? null)
  if (!album) return <EmptyState icon={<Disc3 strokeWidth={1.5} />} title="Album introuvable" />
  const duration = album.tracks.reduce((sum, track) => sum + (track.duration ?? 0), 0)
  return (
    <div className="space-y-8">
      <Back />
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end">
        <MediaThumb item={album.tracks[0]} shape="square" eager className="w-48 shrink-0 rounded-2xl shadow-float sm:w-56" />
        <div className="min-w-0">
          <p className="text-[13px] text-fg-3">Album</p>
          <h1 className="mt-1 text-[30px] leading-tight font-semibold tracking-[-0.03em]">{album.title}</h1>
          <p className="mt-2 text-[15px] text-fg-2">
            {[album.artist, album.year, `${album.tracks.length} morceau${album.tracks.length > 1 ? 'x' : ''}`, formatRuntime(duration)].filter(Boolean).join(' · ')}
          </p>
          <div className="mt-5">
            <PlayButtons tracks={album.tracks} />
          </div>
        </div>
      </div>
      <TrackList tracks={album.tracks} showAlbum={false} numbered />
    </div>
  )
}

export function ArtistPage() {
  const { artist: param } = useParams()
  const artist = decodeURIComponent(param ?? '')
  const { albums, artists } = useMusic()
  const tracks = artists.find(([name]) => name === artist)?.[1] ?? []
  useDocumentTitle(artist)
  if (!tracks.length) return <EmptyState icon={<UserRound strokeWidth={1.5} />} title="Artiste introuvable" />
  return (
    <div className="space-y-8">
      <Back />
      <PageHeader title={artist} subtitle={`${tracks.length} morceau${tracks.length > 1 ? 'x' : ''}`} actions={<PlayButtons tracks={tracks} />} />
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-5 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(176px,1fr))]">
        {albums
          .filter((album) => album.artist === artist)
          .map((album) => (
            <li key={album.key}>
              <AlbumCard album={album} />
            </li>
          ))}
      </ul>
    </div>
  )
}

export function PlaylistPage() {
  const { playlistId } = useParams()
  const navigate = useNavigate()
  const { repo } = useCloud()
  const { playlists, byId } = useLibrary()
  const playlist = playlists.find((entry) => entry.id === playlistId)
  const [renaming, setRenaming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  useDocumentTitle(playlist?.name ?? null)
  const tracks = useMemo(
    () => (playlist?.itemIds ?? []).map((id) => byId.get(id)).filter((track): track is MediaItem => Boolean(track && track.status === 'ready' && track.deletedAt === null)),
    [byId, playlist?.itemIds],
  )
  if (!playlist) return <EmptyState icon={<ListMusic strokeWidth={1.5} />} title="Playlist introuvable" />

  const move = (index: number, delta: number) => {
    const ids = tracks.map((track) => track.id)
    const target = index + delta
    if (target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    void repo.savePlaylist({ ...playlist, itemIds: ids })
  }
  const remove = (id: string) => void repo.savePlaylist({ ...playlist, itemIds: playlist.itemIds.filter((entry) => entry !== id) }).then(() => toast.success('Retiré de la playlist'))

  return (
    <div className="space-y-8">
      <Back />
      <PageHeader
        eyebrow="Playlist"
        title={playlist.name}
        subtitle={`${tracks.length} morceau${tracks.length > 1 ? 'x' : ''} · ${formatRuntime(tracks.reduce((sum, track) => sum + (track.duration ?? 0), 0))}`}
        actions={
          <>
            <PlayButtons tracks={tracks} />
            <Button variant="ghost" onClick={() => setRenaming(true)}>
              Renommer
            </Button>
            <IconButton label="Supprimer la playlist" onClick={() => setDeleting(true)} icon={<Trash2 size={17} strokeWidth={1.5} />} />
          </>
        }
      />
      {tracks.length === 0 ? (
        <EmptyState icon={<ListMusic strokeWidth={1.5} />} title="Playlist vide" description="Ajoutez des morceaux depuis leur menu « … » → Ajouter à une playlist." />
      ) : (
        <TrackList
          tracks={tracks}
          extra={(track, index) => (
            <div className="flex can-hover:opacity-0 can-hover:group-hover:opacity-100">
              <IconButton label="Monter" size="sm" disabled={index === 0} onClick={() => move(index, -1)} icon={<ArrowUp size={15} />} />
              <IconButton label="Descendre" size="sm" disabled={index === tracks.length - 1} onClick={() => move(index, 1)} icon={<ArrowDown size={15} />} />
              <IconButton label="Retirer de la playlist" size="sm" onClick={() => remove(track.id)} icon={<X size={15} />} />
            </div>
          )}
        />
      )}
      {renaming && <PlaylistDialog open={renaming} onOpenChange={setRenaming} playlist={playlist} />}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title="Supprimer cette playlist ?"
        description="Les morceaux restent dans votre bibliothèque."
        confirmLabel="Supprimer"
        onConfirm={() => void repo.deletePlaylist(playlist.id).then(() => navigate('/musique?vue=playlists'))}
      />
    </div>
  )
}


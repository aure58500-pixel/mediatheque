import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { inputClass, TextField } from '@/components/ui/Field'
import { cn } from '@/lib/cn'
import { useMediaActions } from '@/lib/media/hooks'
import type { MediaItem, MediaPatch } from '@/lib/media/types'

interface EditMediaDialogProps {
  item: MediaItem
  open: boolean
  onOpenChange: (open: boolean) => void
}

const toNumber = (value: string) => {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : null
}

/** Title and descriptive metadata, adapted to the category. */
export function EditMediaDialog({ item, open, onOpenChange }: EditMediaDialogProps) {
  const { update } = useMediaActions()
  const [title, setTitle] = useState(item.title)
  const [subtitle, setSubtitle] = useState(item.artist ?? item.author ?? item.subtitle ?? '')
  const [album, setAlbum] = useState(item.album ?? '')
  const [year, setYear] = useState(item.year ? String(item.year) : '')
  const [genres, setGenres] = useState((item.genres ?? []).join(', '))
  const [description, setDescription] = useState(item.description ?? '')
  const [season, setSeason] = useState(item.season ? String(item.season) : '')
  const [episode, setEpisode] = useState(item.episode ? String(item.episode) : '')
  const [track, setTrack] = useState(item.trackNumber ? String(item.trackNumber) : '')
  const [error, setError] = useState<string | null>(null)

  const kind = item.kind
  const subtitleLabel =
    kind === 'music' ? 'Artiste' : kind === 'ebook' || kind === 'audiobook' ? 'Auteur' : kind === 'score' ? 'Compositeur ou artiste' : kind === 'movie' ? 'Réalisation' : null
  const showYear = ['movie', 'episode', 'music', 'ebook', 'audiobook', 'video'].includes(kind)
  const showGenres = ['movie', 'episode', 'music', 'ebook', 'audiobook'].includes(kind)
  const showDescription = ['movie', 'episode', 'ebook', 'audiobook', 'video', 'document'].includes(kind)

  const save = async () => {
    const clean = title.replace(/\s+/g, ' ').trim()
    if (!clean) {
      setError('Le titre ne peut pas être vide.')
      return
    }
    const patch: MediaPatch = { title: clean.slice(0, 300) }
    if (subtitleLabel) {
      const value = subtitle.trim() || null
      patch.subtitle = value
      if (kind === 'music' || kind === 'score') patch.artist = value
      if (kind === 'ebook' || kind === 'audiobook') patch.author = value
    }
    if (kind === 'music') {
      patch.album = album.trim() || null
      patch.trackNumber = toNumber(track)
    }
    if (showYear) patch.year = toNumber(year)
    if (showGenres) {
      patch.genres = genres
        .split(',')
        .map((genre) => genre.trim())
        .filter(Boolean)
        .slice(0, 20)
    }
    if (showDescription) patch.description = description.trim().slice(0, 5000) || null
    if (kind === 'episode') {
      patch.season = toNumber(season)
      patch.episode = toNumber(episode)
    }
    await update(item.id, patch, 'Modifications enregistrées')
    onOpenChange(false)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Modifier les informations"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} className="max-sm:h-11">
            Annuler
          </Button>
          <Button onClick={() => void save()} className="max-sm:h-11">
            Enregistrer
          </Button>
        </>
      }
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <TextField
          label="Titre"
          value={title}
          maxLength={300}
          data-autofocus
          error={error}
          onChange={(event) => {
            setTitle(event.target.value)
            setError(null)
          }}
          containerClassName="sm:col-span-2"
        />
        {subtitleLabel && <TextField label={subtitleLabel} value={subtitle} maxLength={300} onChange={(event) => setSubtitle(event.target.value)} />}
        {kind === 'music' && <TextField label="Album" value={album} maxLength={300} onChange={(event) => setAlbum(event.target.value)} />}
        {kind === 'music' && <TextField label="Piste n°" inputMode="numeric" value={track} onChange={(event) => setTrack(event.target.value)} />}
        {kind === 'episode' && <TextField label="Saison" inputMode="numeric" value={season} onChange={(event) => setSeason(event.target.value)} />}
        {kind === 'episode' && <TextField label="Épisode" inputMode="numeric" value={episode} onChange={(event) => setEpisode(event.target.value)} />}
        {showYear && <TextField label="Année" inputMode="numeric" maxLength={4} value={year} onChange={(event) => setYear(event.target.value)} />}
        {showGenres && <TextField label="Genres" hint="Séparés par des virgules" value={genres} onChange={(event) => setGenres(event.target.value)} />}
        {showDescription && (
          <div className="sm:col-span-2">
            <label htmlFor="media-description" className="mb-1.5 block text-[13px] font-medium text-fg-2">
              Résumé
            </label>
            <textarea
              id="media-description"
              value={description}
              maxLength={5000}
              rows={5}
              onChange={(event) => setDescription(event.target.value)}
              className={cn(inputClass, 'h-auto resize-y py-2.5 leading-relaxed')}
            />
          </div>
        )}
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

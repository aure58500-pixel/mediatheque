import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Spinner } from '@/components/ui/Feedback'
import { api, describeApiError, type ConversionQuote } from '@/lib/cloud/api'
import { formatRuntime } from '@/lib/format'
import type { MediaItem } from '@/lib/media/types'

const usd = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD' })

/**
 * Converting a video costs money (Transcoder API, per output minute): the
 * estimate is always shown and must be confirmed. Nothing starts otherwise.
 */
export function ConversionDialog({ item, open, onOpenChange }: { item: MediaItem; open: boolean; onOpenChange: (open: boolean) => void }) {
  const [mode, setMode] = useState<'mp4' | 'hls'>('mp4')
  // Each estimate is tied to the video and mode it was computed for: switching mode shows the spinner again.
  const [estimate, setEstimate] = useState<{ key: string; quote: ConversionQuote | null; error: string | null } | null>(null)
  const [startError, setStartError] = useState<string | null>(null)
  const [starting, setStarting] = useState(false)
  const key = `${item.id}:${mode}`
  const quote = estimate?.key === key ? estimate.quote : null
  const error = startError ?? (estimate?.key === key ? estimate.error : null)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    const requested = `${item.id}:${mode}`
    api
      .estimateConversion(item.id, mode)
      .then((result) => {
        if (!cancelled) setEstimate({ key: requested, quote: result, error: null })
      })
      .catch((reason: unknown) => {
        if (!cancelled) setEstimate({ key: requested, quote: null, error: describeApiError(reason) })
      })
    return () => {
      cancelled = true
    }
  }, [item.id, mode, open])

  const start = async () => {
    if (!quote) return
    setStarting(true)
    setStartError(null)
    try {
      await api.requestConversion(item.id, mode, quote.costUsd)
      toast.success('Conversion lancée : la vidéo sera lisible dans quelques minutes.')
      onOpenChange(false)
    } catch (reason) {
      setStartError(describeApiError(reason))
    } finally {
      setStarting(false)
    }
  }

  const blocked = quote && (!quote.enabled || quote.remainingMinutes < quote.minutes)

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Convertir pour tous les navigateurs"
      description="La Transcoder API de Google Cloud crée une version H.264 / AAC lisible partout. Ce service est payant : vérifiez l’estimation."
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)} className="max-sm:h-11">
            Annuler
          </Button>
          <Button onClick={() => void start()} disabled={!quote || Boolean(blocked) || starting} className="max-sm:h-11">
            {starting ? 'Démarrage…' : quote ? `Convertir pour ${usd.format(quote.costUsd)}` : 'Convertir'}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-2 text-[13px] font-medium text-fg-2">Version à créer</legend>
          {(['mp4', 'hls'] as const).map((value) => (
            <label key={value} className="flex cursor-pointer gap-3 rounded-xl p-3 ring-1 ring-line-strong ring-inset has-[:checked]:ring-2 has-[:checked]:ring-fg">
              <input type="radio" name="conversion-mode" value={value} checked={mode === value} onChange={() => {
                setMode(value)
                setStartError(null)
              }} className="mt-1 accent-current" />
              <span>
                <span className="block font-medium">{value === 'mp4' ? 'MP4 unique' : 'Streaming adaptatif (HLS)'}</span>
                <span className="mt-0.5 block text-xs text-fg-2">
                  {value === 'mp4' ? 'Le moins cher : une seule qualité, première piste audio.' : 'Deux qualités et toutes les pistes audio (jusqu’à 4). Environ 1,5 × le prix.'}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
        {error && <p role="alert" className="font-medium text-fg">{error}</p>}
        {!quote && !error && (
          <p className="flex items-center gap-2 text-fg-2">
            <Spinner size={16} /> Calcul de l’estimation…
          </p>
        )}
        {quote && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-subtle p-4">
            <dt className="text-fg-2">Durée facturée</dt>
            <dd className="text-right tabular">{formatRuntime(quote.minutes * 60)}</dd>
            <dt className="text-fg-2">Qualités</dt>
            <dd className="text-right tabular">{quote.renditions.map((rendition) => `${rendition.height}p`).join(' + ')}</dd>
            <dt className="text-fg-2">Coût estimé</dt>
            <dd className="text-right font-semibold tabular">{usd.format(quote.costUsd)}</dd>
            <dt className="text-fg-2">Quota restant ce mois-ci</dt>
            <dd className="text-right tabular">{formatRuntime(quote.remainingMinutes * 60)}</dd>
            <dt className="text-fg-2">Région de traitement</dt>
            <dd className="text-right">{quote.location}</dd>
          </dl>
        )}
        {quote && !quote.enabled && (
          <p className="text-fg-2">Les conversions sont désactivées sur cette installation. Elles s’activent dans la configuration (voir la documentation des coûts).</p>
        )}
        {quote?.enabled && quote.remainingMinutes < quote.minutes && <p className="text-fg-2">Le quota mensuel de conversion est atteint.</p>}
      </div>
    </Dialog>
  )
}

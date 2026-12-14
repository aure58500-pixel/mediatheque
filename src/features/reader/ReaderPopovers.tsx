import { Minus, Plus, Rabbit, Turtle } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button, IconButton } from '@/components/ui/Button'
import { inputClass } from '@/components/ui/Field'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { Slider } from '@/components/ui/Slider'
import { Switch } from '@/components/ui/Switch'
import { cn } from '@/lib/cn'
import { useResolvedTheme, useSettings } from '@/lib/settings/hooks'
import { COUNTDOWNS, SPEED_MAX, SPEED_MIN, SPEED_STEP, updateSettings } from '@/lib/settings/store'
import type { FitMode } from '@/lib/storage/types'
import { describeSpeed, formatSpeed } from './speed'

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <span className="block text-[13px] font-medium text-fg">{label}</span>
      {children}
      {hint && <p className="text-xs text-fg-3">{hint}</p>}
    </div>
  )
}

interface SpeedPanelProps {
  speed: number
  onSpeedChange: (speed: number) => void
}

export function SpeedPanel({ speed, onSpeedChange }: SpeedPanelProps) {
  const countdown = useSettings((settings) => settings.reader.countdown)
  const defaultSpeed = useSettings((settings) => settings.reader.defaultSpeed)
  const isDefault = Math.abs(defaultSpeed - speed) < 0.01

  return (
    <div className="space-y-5">
      <div>
        <p className="text-[13px] font-medium text-fg-2">Défilement automatique</p>
        <p className="mt-1 flex items-baseline gap-2">
          <span className="text-[28px] leading-none font-semibold tracking-[-0.02em] tabular">{formatSpeed(speed)}</span>
          <span className="text-[13px] text-fg-2">environ {describeSpeed(speed)}</span>
        </p>
      </div>
      <div className="flex items-center gap-3">
        <Turtle size={18} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
        <Slider
          label="Vitesse du défilement"
          valueText={`${formatSpeed(speed)}, environ ${describeSpeed(speed)}`}
          min={SPEED_MIN}
          max={SPEED_MAX}
          step={SPEED_STEP}
          value={speed}
          onValueChange={onSpeedChange}
        />
        <Rabbit size={18} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
      </div>
      <Row label="Compte à rebours">
        <SegmentedControl
          size="sm"
          label="Compte à rebours avant le défilement"
          value={String(countdown)}
          onValueChange={(value) => updateSettings({ reader: { countdown: Number(value) } })}
          options={COUNTDOWNS.map((value) => ({ value: String(value), label: value === 0 ? 'Aucun' : `${value} s` }))}
          className="w-full [&>*]:flex-1"
        />
      </Row>
      <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
        <p className="text-xs text-fg-3">
          {isDefault ? 'C’est votre vitesse par défaut.' : 'Mémorisée pour cette partition.'}
        </p>
        {!isDefault && (
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2"
            onClick={() => updateSettings({ reader: { defaultSpeed: speed } })}
          >
            Utiliser par défaut
          </Button>
        )}
      </div>
    </div>
  )
}

interface DisplayPanelProps {
  fitMode: FitMode
  onFitModeChange: (mode: FitMode) => void
  zoom: number
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
}

export function DisplayPanel({ fitMode, onFitModeChange, zoom, onZoomIn, onZoomOut, onZoomReset }: DisplayPanelProps) {
  const theme = useSettings((settings) => settings.theme)
  const darkPages = useSettings((settings) => settings.reader.darkPages)
  const autoHide = useSettings((settings) => settings.reader.autoHideControls)
  const resolved = useResolvedTheme()

  return (
    <div className="space-y-5">
      <Row label="Ajustement">
        <SegmentedControl<FitMode>
          size="sm"
          label="Ajustement des pages"
          value={fitMode}
          onValueChange={onFitModeChange}
          options={[
            { value: 'width', label: 'Largeur' },
            { value: 'page', label: 'Page entière' },
          ]}
          className="w-full [&>*]:flex-1"
        />
      </Row>
      <Row label="Zoom">
        <div className="flex items-center gap-2">
          <IconButton label="Zoom arrière" variant="secondary" size="sm" noTooltip onClick={onZoomOut} icon={<Minus size={16} strokeWidth={1.5} />} />
          <button
            type="button"
            onClick={onZoomReset}
            className="h-8 flex-1 rounded-[9px] text-sm font-medium tabular transition-colors hover:bg-subtle"
            aria-label="Réinitialiser le zoom"
          >
            {Math.round(zoom * 100)} %
          </button>
          <IconButton label="Zoom avant" variant="secondary" size="sm" noTooltip onClick={onZoomIn} icon={<Plus size={16} strokeWidth={1.5} />} />
        </div>
      </Row>
      <Row label="Thème">
        <SegmentedControl
          size="sm"
          label="Thème"
          value={theme}
          onValueChange={(value) => updateSettings({ theme: value })}
          options={[
            { value: 'light', label: 'Clair' },
            { value: 'dark', label: 'Sombre' },
            { value: 'system', label: 'Auto' },
          ]}
          className="w-full [&>*]:flex-1"
        />
      </Row>
      <Row
        label="Pages en mode sombre"
        hint={resolved === 'dark' ? 'Inversées : notes claires sur fond sombre.' : 'S’applique lorsque le thème sombre est actif.'}
      >
        <SegmentedControl
          size="sm"
          label="Apparence des pages en mode sombre"
          value={darkPages}
          onValueChange={(value) => updateSettings({ reader: { darkPages: value } })}
          options={[
            { value: 'original', label: 'Originales' },
            { value: 'inverted', label: 'Inversées' },
          ]}
          className={cn('w-full [&>*]:flex-1')}
        />
      </Row>
      <label className="flex cursor-pointer items-center justify-between gap-4 border-t border-line pt-4">
        <span>
          <span className="block text-[13px] font-medium">Masquer les commandes</span>
          <span className="block text-xs text-fg-3">Après quelques secondes sans activité</span>
        </span>
        <Switch
          checked={autoHide}
          onCheckedChange={(checked) => updateSettings({ reader: { autoHideControls: checked } })}
        />
      </label>
    </div>
  )
}

interface PageJumpPanelProps {
  current: number
  count: number
  onJump: (index: number) => void
}

export function PageJumpPanel({ current, count, onJump }: PageJumpPanelProps) {
  const [value, setValue] = useState(String(current + 1))
  const number = Number(value)
  const valid = Number.isInteger(number) && number >= 1 && number <= count

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault()
        if (valid) onJump(number - 1)
      }}
    >
      <label htmlFor="reader-page-jump" className="block text-[13px] font-medium">
        Aller à la page
      </label>
      <div className="flex gap-2">
        <input
          id="reader-page-jump"
          type="number"
          inputMode="numeric"
          min={1}
          max={count}
          value={value}
          autoFocus
          onFocus={(event) => event.target.select()}
          onChange={(event) => setValue(event.target.value)}
          className={cn(inputClass, 'h-9 flex-1 tabular')}
          aria-describedby="reader-page-jump-hint"
        />
        <Button type="submit" disabled={!valid}>
          Aller
        </Button>
      </div>
      <p id="reader-page-jump-hint" className="text-xs text-fg-3">
        Entre 1 et {count}
      </p>
    </form>
  )
}

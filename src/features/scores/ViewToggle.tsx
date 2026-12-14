import { LayoutGrid, List } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { useSettings } from '@/lib/settings/hooks'
import { updateSettings, type LibraryView } from '@/lib/settings/store'

const OPTIONS = [
  { value: 'grid', label: <LayoutGrid size={16} strokeWidth={1.5} />, ariaLabel: 'Grille' },
  { value: 'list', label: <List size={16} strokeWidth={1.5} />, ariaLabel: 'Liste' },
] as const

/** Grid / list switch, remembered in the settings. */
export function ViewToggle() {
  const view = useSettings((settings) => settings.libraryView)
  return (
    <SegmentedControl<LibraryView>
      label="Affichage"
      value={view}
      onValueChange={(libraryView) => updateSettings({ libraryView })}
      options={OPTIONS}
    />
  )
}

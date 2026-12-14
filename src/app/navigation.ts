import { FolderClosed, House, Library, Settings, Star, type LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  end?: boolean
}

export const MAIN_NAV: readonly NavItem[] = [
  { to: '/', label: 'Accueil', icon: House, end: true },
  { to: '/bibliotheque', label: 'Bibliothèque', icon: Library },
  { to: '/favoris', label: 'Favoris', icon: Star },
  { to: '/collections', label: 'Collections', icon: FolderClosed },
]

export const SETTINGS_NAV: NavItem = { to: '/parametres', label: 'Paramètres', icon: Settings }

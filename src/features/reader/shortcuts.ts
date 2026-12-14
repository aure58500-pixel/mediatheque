export interface Shortcut {
  /** Each entry is one key combination, e.g. [['Maj', '↑']]. */
  keys: string[][]
  label: string
}

export const READER_SHORTCUTS: readonly Shortcut[] = [
  { keys: [['Espace']], label: 'Lancer ou mettre en pause le défilement' },
  { keys: [['↓'], ['→'], ['Pg ↓']], label: 'Avancer d’un écran, sans sauter de mesure' },
  { keys: [['↑'], ['←'], ['Pg ↑']], label: 'Revenir en arrière' },
  { keys: [['Début'], ['Fin']], label: 'Première ou dernière page' },
  { keys: [['Maj', '↑'], ['Maj', '↓']], label: 'Accélérer ou ralentir le défilement' },
  { keys: [['+'], ['−']], label: 'Zoom avant ou arrière' },
  { keys: [['0']], label: 'Revenir à l’ajustement (sans zoom)' },
  { keys: [['F']], label: 'Plein écran' },
  { keys: [['?']], label: 'Afficher les raccourcis' },
]

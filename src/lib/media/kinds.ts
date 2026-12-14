import {
  BookHeadphones,
  BookOpen,
  Clapperboard,
  FileText,
  Film,
  Images,
  Music,
  Music2,
  Tv,
  Video,
  type LucideIcon,
} from 'lucide-react'
import type { MediaKind } from '@/shared/kinds'

export interface KindInfo {
  kind: MediaKind
  /** Plural label used in navigation. */
  label: string
  singular: string
  icon: LucideIcon
  /** Route of the category page. */
  route: string
  /** Card shape in grids. */
  shape: 'poster' | 'square' | 'page' | 'landscape'
  accept: string
}

const VIDEO_ACCEPT = 'video/*,.mkv,.mov,.m4v,.webm,.avi,.ts'
const AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.m4b,.flac,.ogg,.opus,.wav,.aac,.aiff'

export const KINDS: Readonly<Record<MediaKind, KindInfo>> = {
  movie: { kind: 'movie', label: 'Films', singular: 'Film', icon: Film, route: '/films', shape: 'poster', accept: VIDEO_ACCEPT },
  episode: { kind: 'episode', label: 'Séries', singular: 'Épisode', icon: Tv, route: '/series', shape: 'landscape', accept: VIDEO_ACCEPT },
  music: { kind: 'music', label: 'Musique', singular: 'Morceau', icon: Music, route: '/musique', shape: 'square', accept: AUDIO_ACCEPT },
  ebook: { kind: 'ebook', label: 'Livres', singular: 'Livre', icon: BookOpen, route: '/livres', shape: 'page', accept: '.pdf,.epub,application/pdf,application/epub+zip' },
  audiobook: {
    kind: 'audiobook',
    label: 'Livres audio',
    singular: 'Livre audio',
    icon: BookHeadphones,
    route: '/livres-audio',
    shape: 'square',
    accept: AUDIO_ACCEPT,
  },
  score: { kind: 'score', label: 'Partitions', singular: 'Partition', icon: Music2, route: '/bibliotheque', shape: 'page', accept: '.pdf,.png,.jpg,.jpeg,.webp' },
  photo: { kind: 'photo', label: 'Photos', singular: 'Photo', icon: Images, route: '/photos', shape: 'square', accept: 'image/*,.heic,.heif,.avif' },
  video: { kind: 'video', label: 'Vidéos', singular: 'Vidéo', icon: Video, route: '/videos', shape: 'landscape', accept: VIDEO_ACCEPT },
  document: {
    kind: 'document',
    label: 'Documents',
    singular: 'Document',
    icon: FileText,
    route: '/documents',
    shape: 'page',
    accept: '*/*',
  },
}

/** Order of the categories in the navigation and on the home page. */
export const KIND_ORDER: readonly MediaKind[] = ['movie', 'episode', 'music', 'ebook', 'audiobook', 'score', 'photo', 'video', 'document']

/** Icon of the home page “continue watching” row. */
export const ContinueIcon = Clapperboard

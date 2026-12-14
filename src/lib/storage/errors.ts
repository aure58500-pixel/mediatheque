export type StorageErrorCode = 'not-found' | 'quota-exceeded' | 'unavailable' | 'conflict' | 'unknown'

export class StorageError extends Error {
  readonly code: StorageErrorCode

  constructor(code: StorageErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'StorageError'
    this.code = code
  }
}

export function isQuotaError(error: unknown): boolean {
  if (error instanceof StorageError) return error.code === 'quota-exceeded'
  if (error instanceof DOMException) {
    return error.name === 'QuotaExceededError' || error.code === 22 || error.code === 1014
  }
  return false
}

/** Converts low-level IndexedDB failures into typed, user-presentable errors. */
export function toStorageError(error: unknown): StorageError {
  if (error instanceof StorageError) return error
  if (isQuotaError(error)) {
    return new StorageError('quota-exceeded', 'L’espace de stockage de ce navigateur est plein.', {
      cause: error,
    })
  }
  if (error instanceof DOMException && (error.name === 'InvalidStateError' || error.name === 'UnknownError')) {
    return new StorageError('unavailable', 'Le stockage local de ce navigateur est indisponible.', {
      cause: error,
    })
  }
  return new StorageError('unknown', 'Une erreur inattendue est survenue lors de l’accès au stockage.', {
    cause: error,
  })
}

/** French message suitable for a toast or an inline error. */
export function describeStorageError(error: unknown): string {
  const storageError = toStorageError(error)
  switch (storageError.code) {
    case 'quota-exceeded':
      return 'Espace de stockage insuffisant. Libérez de la place en supprimant des partitions.'
    case 'not-found':
      return 'Élément introuvable. Il a peut-être été supprimé.'
    case 'unavailable':
      return 'Le stockage local est indisponible (navigation privée ou stockage désactivé ?).'
    case 'conflict':
      return storageError.message
    default:
      return storageError.message
  }
}

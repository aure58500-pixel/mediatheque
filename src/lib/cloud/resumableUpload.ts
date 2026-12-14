/**
 * Direct, resumable upload from the browser to Cloud Storage, through the
 * Firebase Storage endpoint (the protocol used by the Firebase SDK), so the
 * Storage security rules apply and file bytes never go through a server.
 *
 * Unlike the SDK's uploadBytesResumable, the upload session URL is exposed:
 * the caller persists it, and an upload interrupted by a network loss, a
 * closed tab or a reboot resumes from the last byte stored by Google (after
 * the user selects the same file again).
 *
 * Framework-free: also used by the Node.js integration tests.
 */

export interface ResumableUploadOptions {
  /** https://firebasestorage.googleapis.com, or the emulator origin. */
  endpoint: string
  bucket: string
  path: string
  file: Blob
  contentType: string
  /** Firebase ID token, refreshed by the caller when needed. */
  getToken: (forceRefresh?: boolean) => Promise<string>
  /** Existing session to resume (null to start a new upload). */
  sessionUrl?: string | null
  onSession?: (sessionUrl: string) => void
  onProgress?: (uploadedBytes: number, totalBytes: number) => void
  signal?: AbortSignal
  /** Target chunk size; adjusted to the server granularity. Default 8 MiB. */
  chunkSize?: number
  maxRetries?: number
}

export interface UploadResult {
  size: number
  md5Hash: string | null
}

export class UploadError extends Error {
  readonly code: 'forbidden' | 'not-found' | 'network' | 'aborted' | 'server'
  readonly status: number | null

  constructor(code: UploadError['code'], message: string, status: number | null = null) {
    super(message)
    this.name = 'UploadError'
    this.code = code
    this.status = status
  }
}

interface Reply {
  status: number
  header: (name: string) => string | null
  body: string
}

const DEFAULT_CHUNK = 8 * 1024 * 1024
const PRODUCTION_GRANULARITY = 256 * 1024

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new UploadError('aborted', 'Envoi interrompu.'))
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(new UploadError('aborted', 'Envoi interrompu.'))
      },
      { once: true },
    )
  })

function abortError(signal?: AbortSignal): void {
  if (signal?.aborted) throw new UploadError('aborted', 'Envoi interrompu.')
}

/** XMLHttpRequest in browsers (upload progress events), fetch elsewhere. */
function send(
  url: string,
  headers: Record<string, string>,
  body: Blob | string | null,
  signal: AbortSignal | undefined,
  onProgress?: (loaded: number) => void,
): Promise<Reply> {
  if (typeof XMLHttpRequest !== 'undefined') {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open('POST', url, true)
      for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value)
      if (onProgress) xhr.upload.onprogress = (event) => onProgress(event.loaded)
      xhr.onload = () =>
        resolve({ status: xhr.status, header: (name) => xhr.getResponseHeader(name), body: xhr.responseText })
      xhr.onerror = () => reject(new UploadError('network', 'Connexion interrompue.'))
      xhr.ontimeout = () => reject(new UploadError('network', 'Délai dépassé.'))
      xhr.onabort = () => reject(new UploadError('aborted', 'Envoi interrompu.'))
      signal?.addEventListener('abort', () => xhr.abort(), { once: true })
      xhr.send(body)
    })
  }
  return fetch(url, { method: 'POST', headers, body, signal }).then(
    async (response) => ({
      status: response.status,
      header: (name) => response.headers.get(name),
      body: await response.text(),
    }),
    (error: unknown) => {
      if (signal?.aborted) throw new UploadError('aborted', 'Envoi interrompu.')
      throw new UploadError('network', error instanceof Error ? error.message : 'Connexion interrompue.')
    },
  )
}

const retryable = (status: number) => status === 0 || status === 408 || status === 429 || status >= 500

async function authorized(options: ResumableUploadOptions, extra: Record<string, string>, forceRefresh = false) {
  return { ...extra, Authorization: `Firebase ${await options.getToken(forceRefresh)}` }
}

async function startSession(options: ResumableUploadOptions): Promise<{ url: string; granularity: number }> {
  const url = `${options.endpoint}/v0/b/${encodeURIComponent(options.bucket)}/o?name=${encodeURIComponent(options.path)}`
  const body = JSON.stringify({ name: options.path, fullPath: options.path, contentType: options.contentType })
  const headers = {
    'X-Goog-Upload-Protocol': 'resumable',
    'X-Goog-Upload-Command': 'start',
    'X-Goog-Upload-Header-Content-Length': String(options.file.size),
    'X-Goog-Upload-Header-Content-Type': options.contentType,
    'Content-Type': 'application/json; charset=utf-8',
  }
  let reply = await send(url, await authorized(options, headers), body, options.signal)
  if (reply.status === 401) {
    // Expired ID token: refresh it once.
    reply = await send(url, await authorized(options, headers, true), body, options.signal)
  }
  if (reply.status === 403) throw new UploadError('forbidden', 'Envoi refusé par les règles de sécurité.', 403)
  if (reply.status < 200 || reply.status >= 300) {
    throw new UploadError(retryable(reply.status) ? 'network' : 'server', `Démarrage de l’envoi impossible (${reply.status}).`, reply.status)
  }
  const sessionUrl = reply.header('X-Goog-Upload-URL')
  if (!sessionUrl) throw new UploadError('server', 'Réponse du stockage incomplète (URL de session absente).')
  const granularity = Number(reply.header('X-Goog-Upload-Chunk-Granularity')) || PRODUCTION_GRANULARITY
  return { url: sessionUrl, granularity }
}

/** Asks the server how many bytes of a session it already stored. */
export async function querySession(
  sessionUrl: string,
  getToken: ResumableUploadOptions['getToken'],
  signal?: AbortSignal,
): Promise<{ status: 'active' | 'final' | 'gone'; received: number }> {
  const reply = await send(
    sessionUrl,
    { 'X-Goog-Upload-Command': 'query', Authorization: `Firebase ${await getToken()}` },
    null,
    signal,
  )
  if (reply.status === 404 || reply.status === 410 || reply.status === 400) return { status: 'gone', received: 0 }
  if (reply.status < 200 || reply.status >= 300) {
    throw new UploadError(retryable(reply.status) ? 'network' : 'server', `État de l’envoi indisponible (${reply.status}).`, reply.status)
  }
  const status = (reply.header('X-Goog-Upload-Status') ?? 'active').toLowerCase()
  return {
    status: status === 'final' ? 'final' : 'active',
    received: Number(reply.header('X-Goog-Upload-Size-Received')) || 0,
  }
}

/** Abandons a session (the bytes already sent are discarded by Google). */
export async function cancelSession(sessionUrl: string, getToken: ResumableUploadOptions['getToken']): Promise<void> {
  await send(sessionUrl, { 'X-Goog-Upload-Command': 'cancel', Authorization: `Firebase ${await getToken()}` }, null, undefined).catch(
    () => undefined,
  )
}

/**
 * Uploads `file` to `path`, resuming `sessionUrl` when given. Network errors
 * and 5xx responses are retried with exponential backoff; after a failure the
 * offset is re-read from the server, so no byte is sent twice needlessly.
 */
export async function resumableUpload(options: ResumableUploadOptions): Promise<UploadResult> {
  const total = options.file.size
  const maxRetries = options.maxRetries ?? 8
  let sessionUrl = options.sessionUrl ?? null
  let granularity = PRODUCTION_GRANULARITY
  let offset = 0

  if (sessionUrl) {
    const state = await querySession(sessionUrl, options.getToken, options.signal).catch(() => ({ status: 'gone' as const, received: 0 }))
    if (state.status === 'final') {
      options.onProgress?.(total, total)
      return { size: total, md5Hash: null }
    }
    if (state.status === 'gone') sessionUrl = null
    else offset = state.received
  }
  if (!sessionUrl) {
    const session = await startSession(options)
    sessionUrl = session.url
    granularity = session.granularity
    options.onSession?.(sessionUrl)
  }

  const desired = options.chunkSize ?? DEFAULT_CHUNK
  const chunkSize = Math.max(granularity, Math.floor(desired / granularity) * granularity)
  options.onProgress?.(offset, total)

  let attempt = 0
  while (true) {
    abortError(options.signal)
    const end = Math.min(total, offset + chunkSize)
    const last = end >= total
    const chunk = options.file.slice(offset, end)
    let reply: Reply
    try {
      reply = await send(
        sessionUrl,
        await authorized(options, {
          'X-Goog-Upload-Command': last ? 'upload, finalize' : 'upload',
          'X-Goog-Upload-Offset': String(offset),
        }),
        chunk,
        options.signal,
        (loaded) => options.onProgress?.(Math.min(total, offset + loaded), total),
      )
    } catch (error) {
      if (error instanceof UploadError && error.code === 'aborted') throw error
      reply = { status: 0, header: () => null, body: '' }
    }

    if (reply.status >= 200 && reply.status < 300) {
      attempt = 0
      const status = (reply.header('X-Goog-Upload-Status') ?? '').toLowerCase()
      if (last || status === 'final') {
        options.onProgress?.(total, total)
        let md5Hash: string | null = null
        try {
          md5Hash = (JSON.parse(reply.body) as { md5Hash?: string }).md5Hash ?? null
        } catch {
          // The final response body is optional.
        }
        return { size: total, md5Hash }
      }
      offset = end
      options.onProgress?.(offset, total)
      continue
    }
    if (reply.status === 401) {
      // Expired ID token during a long upload: refresh once, then retry the chunk.
      await options.getToken(true)
      continue
    }
    if (reply.status === 403) throw new UploadError('forbidden', 'Envoi refusé par les règles de sécurité.', 403)
    if (reply.status === 404 || reply.status === 410) {
      throw new UploadError('not-found', 'La session d’envoi a expiré : recommencez l’import.', reply.status)
    }
    if (!retryable(reply.status) || attempt >= maxRetries) {
      throw new UploadError(retryable(reply.status) ? 'network' : 'server', `Envoi impossible (${reply.status || 'réseau'}).`, reply.status || null)
    }
    attempt += 1
    await wait(Math.min(30_000, 500 * 2 ** attempt) + Math.random() * 250, options.signal)
    // Resynchronise: the server may have stored part of the failed chunk.
    const state = await querySession(sessionUrl, options.getToken, options.signal).catch(() => null)
    if (state?.status === 'final') {
      options.onProgress?.(total, total)
      return { size: total, md5Hash: null }
    }
    if (state?.status === 'gone') throw new UploadError('not-found', 'La session d’envoi a expiré : recommencez l’import.')
    if (state) offset = state.received
  }
}

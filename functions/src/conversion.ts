/**
 * Optional conversion of videos the browsers cannot play (MKV, AVI, HEVC,
 * AC-3/DTS audio…) with the Transcoder API.
 *
 * Off by default. Three locks must all be open before a single minute is billed:
 *  1. the CONVERSIONS_ENABLED deployment parameter (functions/.env);
 *  2. `config/limits.conversions = { enabled: true, maxMinutesPerMonth: N }` in Firestore;
 *  3. the user confirms the estimated cost shown in the application
 *     (`acceptedCostUsd` must cover the server-side estimate).
 * Minutes are reserved against the monthly quota before the job is created.
 *
 * The Transcoder API is not offered in europe-west9 (Paris): jobs run in
 * europe-west1 (Belgium) and read/write the Paris bucket (inter-region transfer
 * inside Europe, about $0.02/GB).
 */
import { defineBoolean, defineString } from 'firebase-functions/params'
import { HttpsError, onCall } from 'firebase-functions/https'
import {
  FieldValue,
  asId,
  asRecord,
  bucket,
  db,
  log,
  mediaRef,
  quotaRef,
  rateLimit,
  readLimits,
  requireAccess,
  warn,
} from './core.js'
import { convertedPrefix, type MediaKind } from './shared/kinds.js'

const conversionsEnabled = defineBoolean('CONVERSIONS_ENABLED', { default: false })
const transcoderLocation = defineString('TRANSCODER_LOCATION', { default: 'europe-west1' })

/** USD per output minute and per video stream — https://cloud.google.com/transcoder/pricing (December 2026). */
export const TRANSCODER_PRICES = { SD: 0.015, HD: 0.03, UHD: 0.06 } as const

type Mode = 'mp4' | 'hls'

interface Rendition {
  height: number
  bitrateBps: number
}

const classOf = (height: number) => (height < 720 ? 'SD' : height <= 1080 ? 'HD' : 'UHD')

function renditionsFor(sourceHeight: number, mode: Mode): Rendition[] {
  // Never upscale, never produce 4K (cost × 2 for little benefit on a personal library).
  const top = Math.min(sourceHeight || 720, 1080)
  const main = { height: top - (top % 2), bitrateBps: top >= 1080 ? 6_000_000 : top >= 720 ? 3_500_000 : 1_500_000 }
  if (mode === 'mp4' || top <= 480) return [main]
  return [main, { height: 480, bitrateBps: 1_400_000 }]
}

export function estimate(durationSeconds: number, sourceHeight: number, mode: Mode) {
  const minutes = Math.max(1, Math.ceil(durationSeconds / 60))
  const renditions = renditionsFor(sourceHeight, mode)
  const perMinute = renditions.reduce((sum, rendition) => sum + TRANSCODER_PRICES[classOf(rendition.height)], 0)
  return { minutes, renditions, costUsd: Math.round(minutes * perMinute * 100) / 100 }
}

const monthKey = () => new Date().toISOString().slice(0, 7)

function readMedia(data: FirebaseFirestore.DocumentData) {
  const kind = data.kind as MediaKind
  if (!['movie', 'episode', 'video'].includes(kind)) throw new HttpsError('failed-precondition', 'Seules les vidéos peuvent être converties.')
  if (data.status !== 'ready' || data.deletedAt !== null) throw new HttpsError('failed-precondition', 'Vidéo indisponible.')
  const duration = typeof data.duration === 'number' ? data.duration : 0
  if (!duration) throw new HttpsError('failed-precondition', 'Durée inconnue : impossible d’estimer le coût.')
  return { kind, duration, height: typeof data.height === 'number' ? data.height : 0 }
}

/** Cost estimate shown to the user before any conversion. Free: nothing is created. */
export const estimateConversion = onCall({ cors: true }, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'estimateConversion', 60)
  const input = asRecord(request.data)
  const mode: Mode = input.mode === 'hls' ? 'hls' : 'mp4'
  const snapshot = await mediaRef(caller.uid, asId(input.mediaId)).get()
  if (!snapshot.exists) throw new HttpsError('not-found', 'Vidéo introuvable.')
  const media = readMedia(snapshot.data()!)
  const limits = await readLimits()
  const used = ((await quotaRef(caller.uid).get()).get(`conversionMinutes.${monthKey()}`) as number | undefined) ?? 0
  return {
    ...estimate(media.duration, media.height, mode),
    enabled: conversionsEnabled.value() && limits.conversions.enabled,
    remainingMinutes: Math.max(0, limits.conversions.maxMinutesPerMonth - used),
    location: transcoderLocation.value(),
  }
})

function jobConfig(mode: Mode, renditions: Rendition[], audioTracks: number) {
  const video = renditions.map((rendition, index) => ({
    key: `video${index}`,
    videoStream: {
      h264: {
        heightPixels: rendition.height,
        bitrateBps: rendition.bitrateBps,
        // Keep the source frame rate (24, 25, 30…) up to 60 fps.
        frameRate: 60,
        frameRateConversionStrategy: 'DOWNSAMPLE',
        profile: 'high',
        gopDuration: { seconds: 2 },
      },
    },
  }))
  const audio = Array.from({ length: Math.max(1, Math.min(audioTracks, mode === 'hls' ? 4 : 1)) }, (_, index) => ({
    key: `audio${index}`,
    audioStream: {
      codec: 'aac',
      bitrateBps: 160_000,
      channelCount: 2,
      channelLayout: ['fl', 'fr'],
      sampleRateHertz: 48_000,
      mapping: [
        { atomKey: 'atom0', inputKey: 'input0', inputTrack: index + 1, inputChannel: 0, outputChannel: 0 },
        { atomKey: 'atom0', inputKey: 'input0', inputTrack: index + 1, inputChannel: 1, outputChannel: 1 },
      ],
    },
  }))

  if (mode === 'mp4') {
    return {
      inputs: [{ key: 'input0' }],
      editList: [{ key: 'atom0', inputs: ['input0'] }],
      elementaryStreams: [...video, ...audio],
      muxStreams: [{ key: 'mp4', container: 'mp4', fileName: 'video.mp4', elementaryStreams: [video[0].key, audio[0].key] }],
    }
  }
  const videoMux = video.map((stream, index) => ({
    key: `v${index}`,
    container: 'fmp4',
    elementaryStreams: [stream.key],
    segmentSettings: { segmentDuration: { seconds: 6 } },
  }))
  const audioMux = audio.map((stream, index) => ({
    key: `a${index}`,
    container: 'fmp4',
    elementaryStreams: [stream.key],
    segmentSettings: { segmentDuration: { seconds: 6 } },
  }))
  return {
    inputs: [{ key: 'input0' }],
    editList: [{ key: 'atom0', inputs: ['input0'] }],
    elementaryStreams: [...video, ...audio],
    muxStreams: [...videoMux, ...audioMux],
    manifests: [{ fileName: 'manifest.m3u8', type: 'HLS', muxStreams: [...videoMux, ...audioMux].map((mux) => mux.key) }],
  }
}

/** Starts a conversion after an explicit cost confirmation. */
export const requestConversion = onCall({ cors: true }, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'requestConversion', 10)
  const input = asRecord(request.data)
  const mediaId = asId(input.mediaId)
  const mode: Mode = input.mode === 'hls' ? 'hls' : 'mp4'
  const accepted = typeof input.acceptedCostUsd === 'number' ? input.acceptedCostUsd : -1

  const limits = await readLimits()
  if (!conversionsEnabled.value() || !limits.conversions.enabled) {
    throw new HttpsError('failed-precondition', 'Les conversions sont désactivées sur cette installation.')
  }
  const ref = mediaRef(caller.uid, mediaId)
  const snapshot = await ref.get()
  if (!snapshot.exists) throw new HttpsError('not-found', 'Vidéo introuvable.')
  const data = snapshot.data()!
  const media = readMedia(data)
  if (data.conversion?.status === 'pending' || data.conversion?.status === 'running') {
    return { status: data.conversion.status as string }
  }
  const quote = estimate(media.duration, media.height, mode)
  if (accepted < quote.costUsd) throw new HttpsError('failed-precondition', 'Le coût estimé doit être confirmé.')

  // Reserve the minutes first: concurrent requests cannot exceed the monthly quota.
  const month = monthKey()
  await db.runTransaction(async (transaction) => {
    const quota = await transaction.get(quotaRef(caller.uid))
    const used = (quota.get(`conversionMinutes.${month}`) as number | undefined) ?? 0
    if (used + quote.minutes > limits.conversions.maxMinutesPerMonth) {
      throw new HttpsError('resource-exhausted', 'Quota mensuel de conversion atteint.')
    }
    transaction.set(quotaRef(caller.uid), { conversionMinutes: { [month]: used + quote.minutes } }, { merge: true })
  })

  const prefix = convertedPrefix(caller.uid, media.kind, mediaId)
  try {
    const { TranscoderServiceClient } = await import('@google-cloud/video-transcoder')
    const client = new TranscoderServiceClient()
    const projectId = await client.getProjectId()
    const audioTracks = Array.isArray(data.tracks?.audio) ? data.tracks.audio.length : 1
    const [job] = await client.createJob({
      parent: client.locationPath(projectId, transcoderLocation.value()),
      job: {
        inputUri: `gs://${bucket().name}/${data.storagePath as string}`,
        outputUri: `gs://${bucket().name}/${prefix}`,
        config: jobConfig(mode, quote.renditions, audioTracks) as never,
      },
    })
    await ref.update({
      conversion: {
        status: 'pending',
        mode,
        jobName: job.name,
        minutes: quote.minutes,
        estimatedCostUsd: quote.costUsd,
        outputPath: `${prefix}${mode === 'mp4' ? 'video.mp4' : 'manifest.m3u8'}`,
        requestedAt: Date.now(),
        error: null,
      },
      updatedAt: Date.now(),
      syncedAt: FieldValue.serverTimestamp(),
    })
    log('conversion.requested', caller.uid, { mode, minutes: quote.minutes, costUsd: quote.costUsd })
    return { status: 'pending', ...quote }
  } catch (error) {
    // Give the reserved minutes back: nothing will be billed.
    await quotaRef(caller.uid).set({ conversionMinutes: { [month]: FieldValue.increment(-quote.minutes) } }, { merge: true })
    warn('conversion.failed-to-start', caller.uid, { message: (error as Error).message })
    throw new HttpsError('unavailable', 'La conversion n’a pas pu démarrer.')
  }
})

/** Polled by the application while a conversion runs. */
export const getConversionStatus = onCall({ cors: true }, async (request) => {
  const caller = requireAccess(request)
  rateLimit(caller.uid, 'getConversionStatus', 120)
  const ref = mediaRef(caller.uid, asId(asRecord(request.data).mediaId))
  const snapshot = await ref.get()
  const conversion = snapshot.get('conversion') as Record<string, unknown> | undefined
  if (!conversion?.jobName) return { status: 'none' }
  if (conversion.status === 'ready' || conversion.status === 'failed') return { status: conversion.status }

  const { TranscoderServiceClient } = await import('@google-cloud/video-transcoder')
  const [job] = await new TranscoderServiceClient().getJob({ name: conversion.jobName as string })
  const state = String(job.state)
  const status = state === 'SUCCEEDED' ? 'ready' : state === 'FAILED' ? 'failed' : state === 'RUNNING' ? 'running' : 'pending'
  if (status !== conversion.status) {
    await ref.update({
      'conversion.status': status,
      'conversion.error': job.error?.message ?? null,
      'conversion.finishedAt': status === 'ready' || status === 'failed' ? Date.now() : null,
      updatedAt: Date.now(),
      syncedAt: FieldValue.serverTimestamp(),
    })
    log('conversion.status', caller.uid, { status })
  }
  return { status }
})

/**
 * Portée backend (Cloud Functions for Firebase, 2nd generation = Cloud Run functions).
 *
 * Only what really needs a server lives here: access control, upload
 * validation, signed URLs, purging files and video conversions. Everything
 * else (metadata edits, favourites, progress, playlists) is written by the
 * browser to Firestore under strict security rules.
 *
 * Every function scales to zero (region europe-west9, at most 3 instances,
 * see core.ts): nothing is billed while nobody uses the application.
 */
export { activateAccess } from './access.js'
export {
  abortUpload,
  cleanupStaleUploads,
  completeUpload,
  getMediaUrls,
  prepareUpload,
  purgeExpiredTrash,
  purgeMedia,
} from './media.js'
export { estimateConversion, getConversionStatus, requestConversion } from './conversion.js'

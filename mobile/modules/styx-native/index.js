import { requireOptionalNativeModule } from 'expo';

/**
 * iOS-only native helpers. `null` in Expo Go, on Android and on web, so callers must check.
 *
 *   liftSubject(fileUri, x, y) -> Promise<fileUri>   x/y are 0..1 from the image's top-left
 *   sendToWhatsApp(identifier, name, publisher, stickerUris[], animated) -> Promise<void>
 *   isWhatsAppInstalled() -> Promise<boolean>
 *   takePendingCapture() -> string | null       image handed over by the Back Tap shortcut
 *   addListener('onPendingCapture', cb)         fires when one arrives while the app is running
 *
 * Live capture (screen broadcast extension in targets/broadcast):
 *   showBroadcastPicker() -> Promise<void>      opens iOS's "Start Broadcast" sheet for STYX
 *   listBroadcastCaptures() -> [{ id, createdAt, at, opened, source, frames: [{ uri, ms }] }]
 *   removeBroadcastCapture(id)
 *   addListener('onBroadcastCapture', cb)       the extension just saved a sticker
 *
 * Saved screen recordings:
 *   scanRecording(uri) -> Promise<{ reason, captures }>   captures as above; reason: found | wide | nopanel | nosticker | partial
 *   stopScan()                                  ends it early, keeping what was found
 *   addListener('onScanProgress', cb)           { progress: 0..1, found }
 *
 *   buildAnimatedSticker(frameUris[], durationsMs[]) -> Promise<fileUri>   512x512 WebP, <= 500 KB
 */
export default requireOptionalNativeModule('StyxNative');

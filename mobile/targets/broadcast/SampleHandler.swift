import CoreMedia
import ImageIO
import ReplayKit

/// Shared with the main app (app.json `ios.entitlements`). Captures land in `<group>/Captures/<id>/`.
let styxAppGroup = "group.com.fawxcr8tms.styx"
let styxCapturedNotification = "com.fawxcr8tms.styx.captured"

/// STYX's screen-recording extension.
///
/// While the user scrolls TikTok, ReplayKit hands us screen frames. StickerSpotter.swift finds the
/// stickers in them, in the comment list or tapped open, and saves their frames (one for a still
/// sticker, up to 10 s for a moving one) for STYX to turn into WhatsApp stickers. Nothing leaves the phone.
final class SampleHandler: RPBroadcastSampleHandler {
  private var watcher: StickerWatcher?
  private var lastLook = -1.0
  private var lastLookUptime = 0.0

  override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
    guard let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: styxAppGroup)?
      .appendingPathComponent("Captures", isDirectory: true) else { return }
    lastLook = -1
    watcher = StickerWatcher(folder: folder) {
      CFNotificationCenterPostNotification(
        CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(styxCapturedNotification as CFString), nil, nil, true
      )
    }
  }

  override func broadcastFinished() {
    // No frames arrive while the screen is still, so count the time since the last one.
    if lastLook >= 0 { watcher?.end(at: lastLook + max(0, ProcessInfo.processInfo.systemUptime - lastLookUptime)) }
    watcher = nil
  }

  override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
    guard sampleBufferType == .video, let watcher, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
    guard time.isFinite, time - lastLook >= watcher.pause - 0.001 else { return }

    // Portrait only: that's how TikTok shows its comments.
    if let raw = CMGetAttachment(sampleBuffer, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil) as? NSNumber,
       raw.uint32Value != CGImagePropertyOrientation.up.rawValue {
      return
    }
    lastLook = time
    lastLookUptime = ProcessInfo.processInfo.systemUptime
    autoreleasepool { watcher.look(at: buffer, time: time) }
  }
}

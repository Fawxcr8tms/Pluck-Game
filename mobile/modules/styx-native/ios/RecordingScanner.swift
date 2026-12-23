import AVFoundation
import CoreMedia
import Foundation

/// Finds the stickers in a screen recording saved in Photos. Everything stays on the phone.
final class RecordingScanner: @unchecked Sendable {
  struct Unreadable: Error {}

  let folder: URL
  private let lock = NSLock()
  private var stopped = false

  /// `folder` gets one subfolder per sticker (see StickerWatcher).
  init(folder: URL) {
    self.folder = folder
  }

  /// Stops early. What was found so far is kept.
  func stop() {
    lock.lock()
    stopped = true
    lock.unlock()
  }

  private var isStopped: Bool {
    lock.lock()
    defer { lock.unlock() }
    return stopped
  }

  /// Returns "found", or why nothing was. `onProgress` gets 0...1 and the number of stickers so far.
  func scan(_ video: URL, onProgress: @escaping (Double, Int) -> Void) async throws -> SpotterVerdict {
    let asset = AVURLAsset(url: video)
    guard let track = try await asset.loadTracks(withMediaType: .video).first else { throw Unreadable() }
    let seconds = try await asset.load(.duration).seconds
    return try read(asset, track, seconds: seconds.isFinite ? seconds : 0, onProgress: onProgress)
  }

  private func read(_ asset: AVAsset, _ track: AVAssetTrack, seconds: Double, onProgress: (Double, Int) -> Void) throws -> SpotterVerdict {
    let reader = try AVAssetReader(asset: asset)
    let output = AVAssetReaderTrackOutput(
      track: track,
      outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]
    )
    output.alwaysCopiesSampleData = false
    guard reader.canAdd(output) else { throw Unreadable() }
    reader.add(output)
    guard reader.startReading() else { throw Unreadable() }

    let watcher = StickerWatcher(folder: folder)
    var last = -1.0, newest = 0.0
    var skipped: (buffer: CVPixelBuffer, time: Double)?
    var told = Date.distantPast
    var more = true

    while more, !isStopped {
      autoreleasepool {
        guard let sample = output.copyNextSampleBuffer() else {
          more = false
          return
        }
        guard let buffer = CMSampleBufferGetImageBuffer(sample) else { return }
        let time = CMSampleBufferGetPresentationTimeStamp(sample).seconds
        guard time.isFinite else { return }
        newest = max(newest, time)
        // Screen recordings have no frames while nothing changes. If the picture froze right after a
        // frame we skipped, that frame is the one that stayed on screen: look at it after all.
        if let s = skipped, time - s.time >= 0.2 {
          watcher.look(at: s.buffer, time: s.time)
          last = s.time
        }
        skipped = nil
        if time - last < watcher.pause - 0.001 {
          skipped = (buffer, time)
          return
        }
        last = time
        watcher.look(at: buffer, time: time)
      }
      if Date().timeIntervalSince(told) > 0.15 {
        told = Date()
        onProgress(seconds > 0 ? min(1, newest / seconds) : 0, watcher.count)
      }
    }
    if let s = skipped { watcher.look(at: s.buffer, time: s.time) }
    let failed = reader.status == .failed
    reader.cancelReading()
    watcher.end(at: isStopped || failed ? newest : max(newest, seconds))
    if failed, watcher.count == 0 { throw Unreadable() }
    onProgress(1, watcher.count)
    return watcher.verdict
  }
}

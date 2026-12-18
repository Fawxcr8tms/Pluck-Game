import CoreImage
import ImageIO
import ReplayKit
import UniformTypeIdentifiers

/// Shared with the main app (app.json `ios.entitlements`). Captures land in `<group>/Captures/<id>/`.
let pluckAppGroup = "group.com.fawxcr8tms.pluck"
let pluckCapturedNotification = "com.fawxcr8tms.pluck.captured"

/// Pluck's screen-recording extension.
///
/// While the user scrolls TikTok, ReplayKit hands us every screen frame. We look at ~10 a second,
/// find TikTok's white "sticker preview" sheet, cut out the exact sticker rectangle, and save its
/// frames (one frame for a still sticker, up to 10 s for a moving one) for Pluck to turn into a
/// WhatsApp sticker. Nothing leaves the phone.
///
/// Broadcast extensions get roughly 50 MB of memory, so frames are analysed on a coarse grid and
/// written straight to disk instead of being kept in memory.
final class SampleHandler: RPBroadcastSampleHandler {
  private let recorder = CaptureRecorder()
  private var lastAnalysed: Double = -1

  override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
    recorder.reset()
  }

  override func broadcastFinished() {
    recorder.finish()
  }

  override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
    guard sampleBufferType == .video, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer) else { return }
    let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
    guard time.isFinite, time - lastAnalysed >= 0.1 else { return } // 10 fps is plenty for stickers
    lastAnalysed = time

    // Portrait only: that's how TikTok shows the sticker sheet.
    if let raw = CMGetAttachment(sampleBuffer, key: RPVideoSampleOrientationKey as CFString, attachmentModeOut: nil) as? NSNumber,
       raw.uint32Value != CGImagePropertyOrientation.up.rawValue {
      return
    }

    autoreleasepool {
      let box = StickerDetector.find(in: buffer)
      recorder.feed(box: box, buffer: buffer, time: time)
    }
  }
}

// MARK: - Detection

/// Finds the sticker inside TikTok's light-mode sticker sheet. Same rules as the prototype that was
/// checked against a real screen recording:
///  1. the sheet = the tallest band of rows whose left and right edges are (almost) pure white;
///  2. inside it, the sticker = the longest run of rows with a wide stretch of non-white pixels
///     (icons and text are too thin to count);
///  3. its left/right edges = columns that are mostly non-white across those rows.
enum StickerDetector {
  static let step = 4 // look at every 4th pixel each way: ~185k samples on an iPhone screen

  static func find(in buffer: CVPixelBuffer) -> CGRect? {
    guard let g = WhiteGrid(buffer, step: step) else { return nil }
    let w = g.width, h = g.height
    guard w > 24, h > 24, h > w else { return nil }

    // 1. the sheet
    let m = max(1, w / 12)
    var bestTop = 0, bestBottom = 0, start = -1
    for y in 0...h {
      var isSheetRow = false
      if y < h {
        var white = 0
        for x in 0..<m where g.white(x, y) { white += 1 }
        for x in (w - m)..<w where g.white(x, y) { white += 1 }
        isSheetRow = Double(white) / Double(2 * m) > 0.97
      }
      if isSheetRow {
        if start < 0 { start = y }
      } else if start >= 0 {
        if y - start > bestBottom - bestTop { bestTop = start; bestBottom = y }
        start = -1
      }
    }
    guard Double(bestBottom - bestTop) >= Double(h) * 0.15 else { return nil }

    // 2. the sticker's rows
    var runStart = -1, runEnd = -1, curStart = -1, last = -10
    for y in bestTop..<bestBottom {
      var dark = 0
      for x in 0..<w where !g.white(x, y) { dark += 1 }
      guard Double(dark) > Double(w) * 0.15 else { continue }
      if y - last > 1 { curStart = y } // a gap starts a new run
      last = y
      if runStart < 0 || y - curStart > runEnd - runStart { runStart = curStart; runEnd = y }
    }
    guard runStart >= 0 else { return nil }
    let y0 = runStart, y1 = runEnd + 1

    // 3. the sticker's columns
    var x0 = -1, x1 = -1
    for x in 0..<w {
      var dark = 0
      for y in y0..<y1 where !g.white(x, y) { dark += 1 }
      if Double(dark) / Double(y1 - y0) > 0.5 {
        if x0 < 0 { x0 = x }
        x1 = x + 1
      }
    }
    guard x0 >= 0 else { return nil }

    let rect = CGRect(x: x0 * step, y: y0 * step, width: (x1 - x0) * step, height: (y1 - y0) * step)
    return rect.width >= 80 && rect.height >= 80 ? rect : nil
  }
}

/// "Is this pixel sheet-white?" sampled on a grid. ReplayKit usually sends YUV frames; BGRA is handled too.
struct WhiteGrid {
  let width: Int, height: Int
  private var cells: [Bool]

  func white(_ x: Int, _ y: Int) -> Bool { cells[y * width + x] }

  init?(_ buffer: CVPixelBuffer, step: Int) {
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    let fullW = CVPixelBufferGetWidth(buffer), fullH = CVPixelBufferGetHeight(buffer)
    width = fullW / step
    height = fullH / step
    cells = [Bool](repeating: false, count: width * height)

    switch CVPixelBufferGetPixelFormatType(buffer) {
    case kCVPixelFormatType_420YpCbCr8BiPlanarFullRange, kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange:
      let fullRange = CVPixelBufferGetPixelFormatType(buffer) == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
      let minLuma = fullRange ? 235 : 218 // "every channel above ~235" in RGB terms
      guard let yBase = CVPixelBufferGetBaseAddressOfPlane(buffer, 0)?.assumingMemoryBound(to: UInt8.self),
            let cBase = CVPixelBufferGetBaseAddressOfPlane(buffer, 1)?.assumingMemoryBound(to: UInt8.self) else { return nil }
      let yStride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
      let cStride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 1)
      for gy in 0..<height {
        let py = gy * step
        let yRow = yBase + py * yStride, cRow = cBase + (py / 2) * cStride
        for gx in 0..<width {
          let px = gx * step
          guard Int(yRow[px]) > minLuma else { continue }
          let cb = Int(cRow[(px / 2) * 2]) - 128, cr = Int(cRow[(px / 2) * 2 + 1]) - 128
          if abs(cb) <= 10 && abs(cr) <= 10 { cells[gy * width + gx] = true } // bright AND colourless
        }
      }
    case kCVPixelFormatType_32BGRA:
      guard let base = CVPixelBufferGetBaseAddress(buffer)?.assumingMemoryBound(to: UInt8.self) else { return nil }
      let stride = CVPixelBufferGetBytesPerRow(buffer)
      for gy in 0..<height {
        let row = base + gy * step * stride
        for gx in 0..<width {
          let p = row + gx * step * 4
          if min(p[0], p[1], p[2]) > 235 { cells[gy * width + gx] = true }
        }
      }
    default:
      return nil
    }
  }
}

// MARK: - Recording

/// Turns a stream of "sticker box or nothing" into saved captures.
/// A capture starts once the same box shows up twice in a row (so the sheet's slide-up animation is
/// ignored) and ends when the sheet closes or a different sticker appears.
final class CaptureRecorder {
  private var current: Capture?
  private var candidate: CGRect?

  func reset() {
    current = nil
    candidate = nil
  }

  func feed(box: CGRect?, buffer: CVPixelBuffer, time: Double) {
    // The small sticker thumbnails inside the comment list are ~23% of the screen wide; the preview
    // sheet's sticker is ~35-46%. Only the big one counts.
    let screenWidth = CGFloat(CVPixelBufferGetWidth(buffer))
    guard let box, box.width >= screenWidth * 0.3 else {
      candidate = nil
      if let c = current, time - c.lastSeen > 0.6 { finish() }
      return
    }

    if let c = current {
      if Self.same(c.box, box) {
        c.add(buffer, time: time)
        return
      }
      finish() // a different sticker
    }

    if let cand = candidate, Self.same(cand, box) {
      candidate = nil
      let c = Capture(box: box, start: time)
      current = c
      c.add(buffer, time: time)
    } else {
      candidate = box
    }
  }

  func finish() {
    current?.save()
    current = nil
  }

  private static func same(_ a: CGRect, _ b: CGRect) -> Bool {
    abs(a.minX - b.minX) <= 12 && abs(a.minY - b.minY) <= 12 && abs(a.maxX - b.maxX) <= 12 && abs(a.maxY - b.maxY) <= 12
  }
}

/// One sticker being recorded. Frames go to disk as PNGs; a frame identical to the one before just
/// makes the previous frame last longer, so a still sticker ends up as a single frame.
final class Capture {
  static let maxSeconds = 10.0   // WhatsApp's limit for animated stickers
  static let maxFrames = 100
  private static let context = CIContext(options: [.cacheIntermediates: false])

  let box: CGRect
  let start: Double
  private(set) var lastSeen: Double
  private let id: String
  private let dir: URL?
  private var frames: [(file: String, at: Double)] = []
  private var lastThumb: [UInt8] = []

  init(box: CGRect, start: Double) {
    self.box = box
    self.start = start
    lastSeen = start
    id = "\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(8))"
    dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: pluckAppGroup)?
      .appendingPathComponent("Captures", isDirectory: true)
      .appendingPathComponent(".\(id).partial", isDirectory: true)
    if let dir { try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true) }
  }

  func add(_ buffer: CVPixelBuffer, time: Double) {
    lastSeen = time
    guard let dir, time - start <= Self.maxSeconds, frames.count < Self.maxFrames else { return }

    let thumb = Self.thumbnail(buffer, box)
    if !lastThumb.isEmpty, Self.difference(thumb, lastThumb) < 2.5 { return } // nothing moved
    lastThumb = thumb

    // CoreImage's origin is bottom-left; ours is top-left.
    let height = CGFloat(CVPixelBufferGetHeight(buffer))
    let ciRect = CGRect(x: box.minX, y: height - box.maxY, width: box.width, height: box.height)
    let image = CIImage(cvPixelBuffer: buffer).cropped(to: ciRect)
    guard let cg = Self.context.createCGImage(image, from: ciRect) else { return }

    let name = String(format: "frame-%03d.png", frames.count)
    guard let dest = CGImageDestinationCreateWithURL(dir.appendingPathComponent(name) as CFURL, UTType.png.identifier as CFString, 1, nil) else { return }
    CGImageDestinationAddImage(dest, cg, nil)
    if CGImageDestinationFinalize(dest) { frames.append((name, time)) }
  }

  /// Writes capture.json, then renames the folder so Pluck never sees a half-written capture.
  func save() {
    guard let dir else { return }
    let fm = FileManager.default
    guard !frames.isEmpty else { try? fm.removeItem(at: dir); return }

    let end = min(lastSeen + 0.1, start + Self.maxSeconds)
    let list: [[String: Any]] = frames.enumerated().map { i, f in
      let next = i + 1 < frames.count ? frames[i + 1].at : end
      return ["file": f.file, "ms": max(100, Int((next - f.at) * 1000))]
    }
    let meta: [String: Any] = [
      "version": 1,
      "source": "tiktok",
      "createdAt": Int(Date().timeIntervalSince1970 * 1000),
      "width": Int(box.width),
      "height": Int(box.height),
      "frames": list,
    ]
    guard let json = try? JSONSerialization.data(withJSONObject: meta),
          (try? json.write(to: dir.appendingPathComponent("capture.json"))) != nil else { return }
    try? fm.moveItem(at: dir, to: dir.deletingLastPathComponent().appendingPathComponent(id, isDirectory: true))

    CFNotificationCenterPostNotification(
      CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(pluckCapturedNotification as CFString), nil, nil, true
    )
  }

  /// 16x16 brightness samples of the sticker, to spot frames where nothing changed.
  private static func thumbnail(_ buffer: CVPixelBuffer, _ box: CGRect) -> [UInt8] {
    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    let planar = CVPixelBufferIsPlanar(buffer)
    let base = (planar ? CVPixelBufferGetBaseAddressOfPlane(buffer, 0) : CVPixelBufferGetBaseAddress(buffer))?
      .assumingMemoryBound(to: UInt8.self)
    let stride = planar ? CVPixelBufferGetBytesPerRowOfPlane(buffer, 0) : CVPixelBufferGetBytesPerRow(buffer)
    let bytesPerPixel = planar ? 1 : 4
    let offset = planar ? 0 : 1 // BGRA: use green as brightness
    guard let base else { return [] }
    var out = [UInt8](repeating: 0, count: 256)
    for j in 0..<16 {
      let y = Int(box.minY + (CGFloat(j) + 0.5) * box.height / 16)
      for i in 0..<16 {
        let x = Int(box.minX + (CGFloat(i) + 0.5) * box.width / 16)
        out[j * 16 + i] = base[y * stride + x * bytesPerPixel + offset]
      }
    }
    return out
  }

  private static func difference(_ a: [UInt8], _ b: [UInt8]) -> Double {
    guard a.count == b.count, !a.isEmpty else { return .infinity }
    var sum = 0
    for i in 0..<a.count { sum += abs(Int(a[i]) - Int(b[i])) }
    return Double(sum) / Double(a.count)
  }
}

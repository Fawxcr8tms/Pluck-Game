import CoreImage
import ImageIO
import ReplayKit
import UniformTypeIdentifiers

/// Shared with the main app (app.json `ios.entitlements`). Captures land in `<group>/Captures/<id>/`.
let styxAppGroup = "group.com.fawxcr8tms.styx"
let styxCapturedNotification = "com.fawxcr8tms.styx.captured"

/// STYX's screen-recording extension.
///
/// While the user scrolls TikTok, ReplayKit hands us screen frames. We look at up to ~30 a second
/// (10 while a sticker is being recorded), find TikTok's white "sticker preview" sheet, cut out the exact sticker rectangle, and save its
/// frames (one frame for a still sticker, up to 10 s for a moving one) for STYX to turn into a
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
    // 10 fps is plenty for a sticker. While hunting we look more often: a still screen may send no
    // new frames, so the last one of the slide-up animation can be the only good look we get.
    guard time.isFinite, time - lastAnalysed >= (recorder.isCapturing ? 0.1 : 0.03) else { return }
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
/// A capture starts once a box has held still for a moment (so the sheet's slide-up animation is
/// ignored) and ends when the sheet closes or a different sticker appears.
final class CaptureRecorder {
  /// A box we've seen but don't trust yet, with its picture in case no other frame arrives.
  /// (A copy: holding on to ReplayKit's own buffers would starve it of memory.)
  private struct Candidate {
    let box: CGRect
    let time: Double
    let image: CGImage?
    let thumb: [UInt8]
  }

  private var current: Capture?
  private var candidate: Candidate?
  var isCapturing: Bool { current != nil }

  func reset() {
    current = nil
    candidate = nil
  }

  func feed(box found: CGRect?, buffer: CVPixelBuffer, time: Double) {
    let box: CGRect? = found.flatMap { Self.isOpened($0, screenWidth: CGFloat(CVPixelBufferGetWidth(buffer))) ? $0 : nil }

    // No frames for a while means nothing on screen changed, so the candidate really was sitting there.
    // Unless the sticker is higher up now: then the sheet was still rising and we only missed frames.
    if current == nil, let cand = candidate, time - cand.time >= 0.3 {
      let stillRising = box.map { $0.minY < cand.box.minY - 12 } ?? false
      if !stillRising { start(cand, now: time) }
    }

    guard let box else {
      candidate = nil
      if let c = current, time - c.lastSeen > 0.6 { finish() }
      return
    }

    if let c = current {
      if Self.same(c.box, box, within: 12) {
        // Slightly off = the sheet is starting to slide away. Same sticker, but not worth a picture.
        if Self.same(c.box, box, within: 4) { c.add(buffer, time: time) } else { c.lastSeen = time }
        return
      }
      finish() // a different sticker
    }

    if let cand = candidate, Self.same(cand.box, box, within: 4) {
      if time - cand.time >= 0.1 {
        start(cand, now: time)
        current?.add(buffer, time: time)
      }
    } else {
      candidate = Candidate(box: box, time: time, image: Capture.crop(buffer, box), thumb: Capture.thumbnail(buffer, box))
    }
  }

  private func start(_ cand: Candidate, now: Double) {
    candidate = nil
    let c = Capture(box: cand.box, start: cand.time)
    if let image = cand.image { c.add(image, thumb: cand.thumb, time: cand.time) }
    c.lastSeen = now
    current = c
  }

  /// An opened sticker sits in the middle of the screen, with its longer side ~46% of the screen's
  /// width. The ones in the comment list sit to the left and are at most ~31%.
  private static func isOpened(_ box: CGRect, screenWidth: CGFloat) -> Bool {
    max(box.width, box.height) >= screenWidth * 0.38 && abs(box.midX - screenWidth / 2) <= screenWidth * 0.05
  }

  func finish() {
    current?.save()
    current = nil
  }

  private static func same(_ a: CGRect, _ b: CGRect, within px: CGFloat) -> Bool {
    abs(a.minX - b.minX) <= px && abs(a.minY - b.minY) <= px && abs(a.maxX - b.maxX) <= px && abs(a.maxY - b.maxY) <= px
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
  var lastSeen: Double
  private let id: String
  private let dir: URL?
  private var frames: [(file: String, at: Double)] = []
  private var lastThumb: [UInt8] = []

  init(box: CGRect, start: Double) {
    self.box = box
    self.start = start
    lastSeen = start
    id = "\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(8))"
    dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: styxAppGroup)?
      .appendingPathComponent("Captures", isDirectory: true)
      .appendingPathComponent(".\(id).partial", isDirectory: true)
    if let dir { try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true) }
  }

  func add(_ buffer: CVPixelBuffer, time: Double) {
    lastSeen = time
    guard hasRoom(at: time) else { return }
    let thumb = Self.thumbnail(buffer, box)
    if !lastThumb.isEmpty, Self.difference(thumb, lastThumb) < 2.5 { return } // nothing moved
    if let image = Self.crop(buffer, box) { add(image, thumb: thumb, time: time) }
  }

  func add(_ image: CGImage, thumb: [UInt8], time: Double) {
    guard hasRoom(at: time), let dir else { return }
    lastThumb = thumb
    let name = String(format: "frame-%03d.png", frames.count)
    guard let dest = CGImageDestinationCreateWithURL(dir.appendingPathComponent(name) as CFURL, UTType.png.identifier as CFString, 1, nil) else { return }
    CGImageDestinationAddImage(dest, image, nil)
    if CGImageDestinationFinalize(dest) { frames.append((name, time)) }
  }

  private func hasRoom(at time: Double) -> Bool {
    dir != nil && time - start <= Self.maxSeconds && frames.count < Self.maxFrames
  }

  static func crop(_ buffer: CVPixelBuffer, _ box: CGRect) -> CGImage? {
    // CoreImage's origin is bottom-left; ours is top-left.
    let height = CGFloat(CVPixelBufferGetHeight(buffer))
    let rect = CGRect(x: box.minX, y: height - box.maxY, width: box.width, height: box.height)
    return context.createCGImage(CIImage(cvPixelBuffer: buffer).cropped(to: rect), from: rect)
  }

  /// Writes capture.json, then renames the folder so STYX never sees a half-written capture.
  func save() {
    guard let dir else { return }
    let fm = FileManager.default
    guard !frames.isEmpty else { try? fm.removeItem(at: dir); return }
    if frames.count == 2 { frames.removeLast() } // a stray second frame is the sheet moving, not the sticker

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
      CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName(styxCapturedNotification as CFString), nil, nil, true
    )
  }

  /// 16x16 brightness samples of the sticker, to spot frames where nothing changed.
  static func thumbnail(_ buffer: CVPixelBuffer, _ box: CGRect) -> [UInt8] {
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

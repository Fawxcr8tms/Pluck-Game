import CoreGraphics
import CoreVideo
import Foundation
import ImageIO
import UniformTypeIdentifiers

// The sticker spotter: give it frames of TikTok (light mode) and it saves every sticker it sees,
// moving ones with all their frames, whether they play in the comment list or were tapped open.
//
// One file, three users:
//  - the app, for a saved screen recording (RecordingScanner.swift);
//  - the Live capture extension (targets/broadcast). expo-target.config.js copies this file there at
//    prebuild, so edit it here, never the copy;
//  - test/main.swift, which runs it on a fake TikTok recording on GitHub's Mac.
// The rules and numbers come from the web demo's version, which was tuned on a real recording.

// MARK: - Shapes

/// A rectangle in spotter pixels (see ScreenFrame).
struct StickerBox {
  var x: Int, y: Int, w: Int, h: Int
  /// Tapped open: big and in the middle. Otherwise it's sitting in the comment list.
  var opened = false

  func near(_ o: StickerBox, _ px: Int) -> Bool {
    abs(x - o.x) <= px && abs(y - o.y) <= px && abs(x + w - o.x - o.w) <= px && abs(y + h - o.y - o.h) <= px
  }
}

/// What a frame showed. If nothing is ever caught, the most telling one explains why.
enum SpotterVerdict: String {
  case found
  case wide       // wider than tall: not a phone held upright
  case nopanel    // no white TikTok panel
  case nosticker  // a panel, but nothing sticker-like on it
  case partial    // stickers only half in view
}

// MARK: - Reading a frame

/// One screen frame. Small pictures (ReplayKit often shrinks the screen to 886 px, re-saved videos can be
/// smaller still) are read as if they were 1170 px wide, so one set of numbers fits every size.
final class ScreenFrame {
  let width: Int, height: Int
  private let buffer: CVPixelBuffer
  private let realWidth: Int, realHeight: Int
  private let scale: Double // real pixels per spotter pixel
  private let planar: Bool
  private let base: UnsafePointer<UInt8>, stride: Int       // brightness, or BGRA
  private let colour: UnsafePointer<UInt8>, colourStride: Int
  private let bright: [UInt8]                               // stored brightness -> 0...255
  private let red: Double, green1: Double, green2: Double, blue: Double

  init?(_ buffer: CVPixelBuffer) {
    let format = CVPixelBufferGetPixelFormatType(buffer)
    let full = format == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    let isPlanar = full || format == kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    guard isPlanar || format == kCVPixelFormatType_32BGRA else { return nil }

    CVPixelBufferLockBaseAddress(buffer, .readOnly)
    let first = isPlanar ? CVPixelBufferGetBaseAddressOfPlane(buffer, 0) : CVPixelBufferGetBaseAddress(buffer)
    let second = isPlanar ? CVPixelBufferGetBaseAddressOfPlane(buffer, 1) : first
    guard let first, let second else {
      CVPixelBufferUnlockBaseAddress(buffer, .readOnly)
      return nil
    }
    self.buffer = buffer
    planar = isPlanar
    base = UnsafePointer(first.assumingMemoryBound(to: UInt8.self))
    colour = UnsafePointer(second.assumingMemoryBound(to: UInt8.self))
    stride = isPlanar ? CVPixelBufferGetBytesPerRowOfPlane(buffer, 0) : CVPixelBufferGetBytesPerRow(buffer)
    colourStride = isPlanar ? CVPixelBufferGetBytesPerRowOfPlane(buffer, 1) : 0
    bright = (0..<256).map { v in
      full || !isPlanar ? UInt8(v) : UInt8(max(0, min(255, (Double(v - 16) * 255 / 219).rounded())))
    }

    let matrix = CVBufferCopyAttachment(buffer, kCVImageBufferYCbCrMatrixKey, nil) as? String
    let k = full ? 1.0 : 255.0 / 224.0
    if matrix == (kCVImageBufferYCbCrMatrix_ITU_R_601_4 as String) {
      red = 1.402 * k; green1 = 0.344 * k; green2 = 0.714 * k; blue = 1.772 * k
    } else {
      red = 1.5748 * k; green1 = 0.1873 * k; green2 = 0.4681 * k; blue = 1.8556 * k
    }

    let w = CVPixelBufferGetWidth(buffer), h = CVPixelBufferGetHeight(buffer)
    realWidth = w
    realHeight = h
    let grow = w < 900 && h > w ? 1170.0 / Double(w) : 1
    scale = 1 / grow
    width = Int((Double(w) * grow).rounded())
    height = Int((Double(h) * grow).rounded())
  }

  deinit { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }

  /// Brightness of a real pixel.
  @inline(__always) private func level(_ px: Int, _ py: Int) -> Int {
    if planar { return Int(bright[Int(base[py * stride + px])]) }
    let p = base + py * stride + px * 4
    return (Int(p[2]) * 299 + Int(p[1]) * 587 + Int(p[0]) * 114) / 1000
  }

  @inline(__always) private func rgb(_ px: Int, _ py: Int) -> (UInt8, UInt8, UInt8) {
    if !planar {
      let p = base + py * stride + px * 4
      return (p[2], p[1], p[0])
    }
    let y = Double(bright[Int(base[py * stride + px])])
    let c = colour + (py / 2) * colourStride + (px / 2) * 2
    let cb = Double(c[0]) - 128, cr = Double(c[1]) - 128
    return (Self.byte(y + red * cr), Self.byte(y - green1 * cb - green2 * cr), Self.byte(y + blue * cb))
  }

  @inline(__always) private static func byte(_ v: Double) -> UInt8 { UInt8(max(0, min(255, v + 0.5))) }

  /// Marks every `step`-th pixel: 1 = has some colour or darkness ("ink"), 0 = white.
  func readInk(into ink: UnsafeMutableBufferPointer<UInt8>, columns: Int, rows: Int, step: Int) {
    for gy in 0..<rows {
      let py = scale == 1 ? gy * step : min(realHeight - 1, Int((Double(gy * step) + 0.5) * scale))
      for gx in 0..<columns {
        let px = scale == 1 ? gx * step : min(realWidth - 1, Int((Double(gx * step) + 0.5) * scale))
        var isInk = true
        if level(px, py) > 235 { // darker than that can't be white, whatever its colour
          let (r, g, b) = rgb(px, py)
          isInk = min(r, g, b) <= 235
        }
        ink[gy * columns + gx] = isInk ? 1 : 0
      }
    }
  }

  /// Brightness of a block, one value per spotter pixel.
  func luma(_ x: Int, _ y: Int, _ w: Int, _ h: Int) -> [UInt8] {
    var out = [UInt8](repeating: 255, count: max(0, w * h))
    for j in 0..<h {
      for i in 0..<w {
        if scale == 1 {
          out[j * w + i] = UInt8(level(x + i, y + j))
          continue
        }
        let fx = max(0, (Double(x + i) + 0.5) * scale - 0.5), fy = max(0, (Double(y + j) + 0.5) * scale - 0.5)
        let ax = min(realWidth - 1, Int(fx)), ay = min(realHeight - 1, Int(fy))
        let bx = min(realWidth - 1, ax + 1), by = min(realHeight - 1, ay + 1)
        let u = fx - Double(ax), v = fy - Double(ay)
        let top = Double(level(ax, ay)) * (1 - u) + Double(level(bx, ay)) * u
        let bottom = Double(level(ax, by)) * (1 - u) + Double(level(bx, by)) * u
        out[j * w + i] = UInt8(max(0, min(255, top * (1 - v) + bottom * v)))
      }
    }
    return out
  }

  /// Average brightness of 16 x 16 patches: enough to tell whether two pictures are the same.
  func thumbnail(_ b: StickerBox) -> [Float] {
    let l = luma(b.x, b.y, b.w, b.h), cw = max(1, b.w / 16), ch = max(1, b.h / 16)
    var out = [Float](repeating: 0, count: 256)
    for j in 0..<16 {
      for i in 0..<16 {
        var sum = 0, n = 0
        for y in Swift.stride(from: j * ch, to: min(b.h, (j + 1) * ch), by: 3) {
          for x in Swift.stride(from: i * cw, to: min(b.w, (i + 1) * cw), by: 3) {
            sum += Int(l[y * b.w + x])
            n += 1
          }
        }
        out[j * 16 + i] = Float(sum) / Float(max(1, n))
      }
    }
    return out
  }

  /// The sticker itself, at the video's own size.
  func picture(_ b: StickerBox) -> StickerPicture {
    let x0 = min(realWidth - 1, Int((Double(b.x) * scale).rounded())), y0 = min(realHeight - 1, Int((Double(b.y) * scale).rounded()))
    let w = max(1, min(realWidth - x0, Int((Double(b.w) * scale).rounded())))
    let h = max(1, min(realHeight - y0, Int((Double(b.h) * scale).rounded())))
    var pixels = [UInt8](repeating: 255, count: w * h * 4)
    for y in 0..<h {
      for x in 0..<w {
        let (r, g, b) = rgb(x0 + x, y0 + y), q = (y * w + x) * 4
        pixels[q] = r
        pixels[q + 1] = g
        pixels[q + 2] = b
      }
    }
    return StickerPicture(width: w, height: h, pixels: Data(pixels))
  }

  /// Exact edges (the grid is 4 px coarse). Also says whether the sticker is sliced by the edge of the
  /// list: whole ones have rounded, white corners.
  func trueEdges(_ b: StickerBox) -> (box: StickerBox, cut: Bool) {
    let p = StickerFinder.step
    let x = max(0, b.x - p), y = max(0, b.y - p)
    let w = min(width - x, b.w + p * 2), h = min(height - y, b.h + p * 2)
    let l = luma(x, y, w, h)

    func column(_ i: Int) -> Bool {
      var n = 0
      for j in 0..<h where l[j * w + i] < 240 { n += 1 }
      return Double(n) > Double(h) * 0.4
    }
    func row(_ j: Int) -> Bool {
      if l[j * w] < 232 { return false } // ink left of the sticker too: that's the divider line
      var n = 0
      for i in 0..<w where l[j * w + i] < 240 { n += 1 }
      return Double(n) > Double(w) * 0.4
    }
    var x0 = 0, x1 = w - 1, y0 = 0, y1 = h - 1
    while x0 < p * 2, !column(x0) { x0 += 1 }
    while x1 > w - 1 - p * 2, !column(x1) { x1 -= 1 }
    while y0 < p * 2, !row(y0) { y0 += 1 }
    while y1 > h - 1 - p * 2, !row(y1) { y1 -= 1 }

    // Sharp corner = as dark as the picture 10 px further along. (Pale pictures can't tell, so they pass.)
    func sharp(_ cx: Int, _ dx: Int, _ cy: Int) -> Bool {
      let picture = Double(l[cy * w + cx + dx * 10])
      return picture < 215 && Double(l[cy * w + cx]) < picture + (255 - picture) * 0.2
    }
    // The hairline above the comment bar, right where the sticker ends.
    let y2 = max(0, y + y1 - 12), n2 = min(height - y2, 28), side = luma(4, y2, 16, n2)
    var line = 255
    for j in 0..<n2 {
      var sum = 0
      for i in 0..<16 { sum += Int(side[j * 16 + i]) }
      line = min(line, sum / 16)
    }
    let cut = line < 249 || [y0, y1].contains { sharp(x0, 1, $0) && sharp(x1, -1, $0) }
    return (StickerBox(x: x + x0, y: y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1, opened: b.opened), cut)
  }
}

struct StickerPicture {
  let width: Int, height: Int
  let pixels: Data // RGBX

  func writePNG(to url: URL) -> Bool {
    guard let provider = CGDataProvider(data: pixels as CFData),
          let space = CGColorSpace(name: CGColorSpace.sRGB),
          let image = CGImage(
            width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: space,
            bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: provider,
            decode: nil, shouldInterpolate: false, intent: .defaultIntent
          ),
          let file = CGImageDestinationCreateWithURL(url as CFURL, UTType.png.identifier as CFString, 1, nil) else { return false }
    CGImageDestinationAddImage(file, image, nil)
    return CGImageDestinationFinalize(file)
  }
}

// MARK: - Finding stickers in one frame

final class StickerFinder {
  static let step = 4 // look at every 4th pixel each way
  private var ink: [UInt8] = []
  private var todo: [Int32] = []

  func find(in f: ScreenFrame) -> (verdict: SpotterVerdict, boxes: [StickerBox]) {
    let w = f.width / Self.step, h = f.height / Self.step
    guard w > 24, h > w else { return (.wide, []) }
    if ink.count != w * h {
      ink = [UInt8](repeating: 0, count: w * h)
      todo = [Int32](repeating: 0, count: w * h)
    }
    return ink.withUnsafeMutableBufferPointer { ink in
      todo.withUnsafeMutableBufferPointer { todo in
        f.readInk(into: ink, columns: w, rows: h, step: Self.step)
        return Self.search(ink, todo, w, h, screen: Double(f.width))
      }
    }
  }

  private static func search(
    _ ink: UnsafeMutableBufferPointer<UInt8>, _ todo: UnsafeMutableBufferPointer<Int32>, _ w: Int, _ h: Int, screen: Double
  ) -> (verdict: SpotterVerdict, boxes: [StickerBox]) {
    // 1. The panel: the tallest band of rows with a white left margin and a mostly white right one
    // (the scroll bar lives there).
    let m = max(1, Int((Double(w) * 0.02).rounded()))
    var top = 0, bottom = 0, start = -1
    for y in 0...h {
      var isPanel = false
      if y < h {
        var left = 0, right = 0
        for x in 0..<m {
          left += Int(ink[y * w + x])
          right += Int(ink[y * w + w - 1 - x])
        }
        isPanel = left == 0 && right * 2 <= m
      }
      if isPanel {
        if start < 0 { start = y }
      } else if start >= 0 {
        if y - start > bottom - top { top = start; bottom = y }
        start = -1
      }
    }
    guard Double(bottom - top) >= Double(h) * 0.15 else { return (.nopanel, []) }

    // 2. Connected blobs of colour on it, kept when they are sticker-sized.
    var boxes: [StickerBox] = [], sawPart = false
    for s in (top * w)..<(bottom * w) where ink[s] == 1 {
      var n = 1, area = 0, x0 = w, x1 = 0, y0 = h, y1 = 0
      todo[0] = Int32(s)
      ink[s] = 2
      while n > 0 {
        n -= 1
        let q = Int(todo[n]), y = q / w, x = q - y * w
        area += 1
        if x < x0 { x0 = x }
        if x > x1 { x1 = x }
        if y < y0 { y0 = y }
        if y > y1 { y1 = y }
        if x > 0, ink[q - 1] == 1 { ink[q - 1] = 2; todo[n] = Int32(q - 1); n += 1 }
        if x < w - 1, ink[q + 1] == 1 { ink[q + 1] = 2; todo[n] = Int32(q + 1); n += 1 }
        if y > top, ink[q - w] == 1 { ink[q - w] = 2; todo[n] = Int32(q - w); n += 1 }
        if y < bottom - 1, ink[q + w] == 1 { ink[q + w] = 2; todo[n] = Int32(q + w); n += 1 }
      }
      let columns = x1 - x0 + 1, rows = y1 - y0 + 1
      var b = StickerBox(x: x0 * step, y: y0 * step, w: columns * step, h: rows * step)
      let long = Double(max(b.w, b.h)) / screen, short = Double(min(b.w, b.h)) / screen
      if short < 0.12 || long > 0.62 || Double(area) < Double(columns * rows) * 0.35 { continue }
      if long < 0.25 { sawPart = true; continue }                          // too small, or half scrolled away
      if y1 >= bottom - 2, bottom < h - 2 { sawPart = true; continue }     // cut off by the comment bar
      b.opened = long >= 0.38 && abs(Double(b.x) + Double(b.w) / 2 - screen / 2) <= screen * 0.05
      if !b.opened, long > 0.36 { continue }
      boxes.append(b)
    }
    return (boxes.isEmpty ? (sawPart ? .partial : .nosticker) : .found, boxes)
  }
}

// MARK: - Following stickers over time

/// Follows stickers from frame to frame and writes each one to `folder` as `<id>/capture.json` plus PNGs
/// (one for a still sticker). Frames go to disk quickly: the Live extension only gets about 50 MB of memory.
final class StickerWatcher {
  static let maxSeconds = 10.0 // WhatsApp's limit for moving stickers
  static let maxFrames = 100

  private final class Frame {
    let at: Double, thumb: [Float]
    var picture: StickerPicture? // until it's on disk
    var file: String?
    init(at: Double, thumb: [Float], picture: StickerPicture) {
      self.at = at
      self.thumb = thumb
      self.picture = picture
    }
  }

  private final class Track {
    let seen: StickerBox, box: StickerBox, cut: Bool, born: Double
    var last: Double, off = 0
    var next: Track? // the same sticker a few pixels further, in case that's where it comes to rest
    var frames: [Frame] = []
    var id: String?
    init(seen: StickerBox, box: StickerBox, cut: Bool, born: Double) {
      self.seen = seen
      self.box = box
      self.cut = cut
      self.born = born
      last = born
    }
  }

  private struct Kept {
    let id: String, ratio: Double, opened: Bool, moving: Bool, loop: Bool, seconds: Double, thumbs: [[Float]]
  }

  private let folder: URL
  private let onCatch: () -> Void
  private let finder = StickerFinder()
  private var tracks: [Track] = []
  private var kept: [Kept] = []
  private var lastTime: Double?
  private var verdicts: [SpotterVerdict: Int] = [:]

  init(folder: URL, onCatch: @escaping () -> Void = {}) {
    self.folder = folder
    self.onCatch = onCatch
  }

  /// While something is being followed, 10 looks a second will do. Otherwise look more often: a still
  /// screen sends no new frames, so the last one of an animation may be the only good look we get.
  var pause: Double { tracks.contains { $0.last - $0.born >= 0.1 } ? 0.1 : 0.03 }

  var count: Int { kept.count }

  /// Why nothing was caught.
  var verdict: SpotterVerdict {
    if !kept.isEmpty { return .found }
    if verdicts[.wide] != nil { return .wide }
    if verdicts[.found] != nil || verdicts[.partial] != nil { return .partial } // seen, but never for long enough
    return verdicts[.nosticker] != nil ? .nosticker : .nopanel
  }

  func look(at buffer: CVPixelBuffer, time t: Double) {
    guard let f = ScreenFrame(buffer) else { return }
    let (verdict, boxes) = finder.find(in: f)
    verdicts[verdict, default: 0] += 1

    // A quiet gap means nothing on screen changed, so what we saw was still sitting there.
    // Unless it turns up higher now: then a panel was sliding in and we only missed frames.
    if let lastTime, t - lastTime >= 0.3 {
      for k in tracks where !boxes.contains(where: { $0.opened && k.seen.opened && $0.y < k.seen.y - 12 }) { (k.next ?? k).last = t - 0.01 }
    }
    lastTime = t

    var left = boxes, stay: [Track] = []
    for k in tracks {
      if let i = left.firstIndex(where: { $0.near(k.seen, 8) }) {
        let b = left.remove(at: i)
        // A little off is jitter. The same bit off three times running means it has only now come to
        // rest, so what counts is the track that started there (`next`).
        if b.near(k.seen, 4) {
          k.next = nil
          grow(k, f, t)
        } else if let next = k.next, b.near(next.seen, 3) {
          grow(next, f, t)
          k.last = t
          k.off += 1
          if k.off >= 3 {
            k.next = nil
            finish(k)
            stay.append(next)
            continue
          }
        } else {
          k.next = follow(b, f, t)
          k.off = 1
          k.last = t
        }
        stay.append(k)
      } else if left.contains(where: { abs($0.x - k.seen.x) <= 8 && abs($0.w - k.seen.w) <= 8 }) || t - k.last > 0.5 {
        finish(k) // it scrolled, or it's gone
      } else {
        stay.append(k) // blinked: give it a moment
      }
    }
    tracks = stay
    for b in left { tracks.append(follow(b, f, t)) }
    for k in tracks where !k.cut && t - k.born >= 0.2 { store(k) }
  }

  private func follow(_ b: StickerBox, _ f: ScreenFrame, _ t: Double) -> Track {
    let (box, cut) = f.trueEdges(b)
    let k = Track(seen: b, box: box, cut: cut && !b.opened, born: t)
    if !k.cut { k.frames.append(Frame(at: t, thumb: f.thumbnail(box), picture: f.picture(box))) }
    return k
  }

  private func grow(_ k: Track, _ f: ScreenFrame, _ t: Double) {
    k.last = t
    if k.cut || t - k.born > Self.maxSeconds || k.frames.count >= Self.maxFrames { return }
    let thumb = f.thumbnail(k.box)
    if let before = k.frames.last, Self.moved(thumb, before.thumb) {
      k.frames.append(Frame(at: t, thumb: thumb, picture: f.picture(k.box)))
    }
  }

  /// The video ended (or the broadcast stopped) at `time`.
  func end(at time: Double) {
    if let lastTime, time - lastTime >= 0.3 { for k in tracks { (k.next ?? k).last = time - 0.01 } }
    tracks.forEach(finish)
    tracks = []
  }

  // MARK: Comparing pictures

  /// How different two pictures are overall.
  private static func apart(_ a: [Float], _ b: [Float]) -> Float {
    var sum: Float = 0
    for i in 0..<256 { sum += abs(a[i] - b[i]) }
    return sum / 256
  }

  /// Did any patch change? (A blink does; compression shimmer stays under 9.)
  private static func moved(_ a: [Float], _ b: [Float]) -> Bool {
    for i in 0..<256 where abs(a[i] - b[i]) >= 10 { return true }
    return false
  }

  private static func same(_ a: Kept, _ b: Kept) -> Bool {
    abs(a.ratio - b.ratio) <= 0.08 && a.thumbs.contains { p in b.thumbs.contains { q in apart(p, q) < 14 } }
  }

  /// The shortest stretch that repeats, so a looping sticker is saved as one clean loop.
  private static func loopLength(_ frames: [Frame], end: Double) -> Double? {
    let n = Int((end - frames[0].at) / 0.1)
    guard n >= 10 else { return nil }
    var at: [[Float]] = [], k = 0
    for i in 0..<n {
      while k + 1 < frames.count, frames[k + 1].at <= frames[0].at + Double(i) * 0.1 + 0.02 { k += 1 }
      at.append(frames[k].thumb)
    }
    let longest = n - 5
    var gap = [Float](repeating: 0, count: longest + 1), sum: Float = 0
    for lag in 1...longest {
      var s: Float = 0
      for i in 0..<(n - lag) { s += apart(at[i], at[i + lag]) }
      gap[lag] = s / Float(n - lag)
      sum += gap[lag]
    }
    let usual = sum / Float(longest)
    for lag in 4...longest where gap[lag] < usual * 0.35 && gap[lag] <= gap[lag - 1] {
      if lag == longest || gap[lag + 1] >= gap[lag] { return Double(lag) * 0.1 }
    }
    return nil
  }

  // MARK: Saving

  private func partial(_ id: String) -> URL { folder.appendingPathComponent(".\(id).partial", isDirectory: true) }

  /// Moves a sticker's pictures from memory to disk.
  private func store(_ k: Track) {
    if k.id == nil {
      let id = "\(Int(Date().timeIntervalSince1970 * 1000))-\(UUID().uuidString.prefix(8))"
      try? FileManager.default.createDirectory(at: partial(id), withIntermediateDirectories: true)
      k.id = id
    }
    guard let id = k.id else { return }
    for (i, f) in k.frames.enumerated() {
      guard let picture = f.picture else { continue }
      let name = String(format: "frame-%03d.png", i)
      if picture.writePNG(to: partial(id).appendingPathComponent(name)) { f.file = name }
      f.picture = nil
    }
  }

  private func finish(_ k: Track) {
    settle(k)
    if let next = k.next { settle(next) }
  }

  private func settle(_ k: Track) {
    let fm = FileManager.default
    // Tapped open counts at once. In the list it has to stay put for a moment, or every scroll would
    // fill the vault.
    guard !k.cut, k.last - k.born >= (k.seen.opened ? 0.1 : 0.8) - 0.001 else {
      if let id = k.id { try? fm.removeItem(at: partial(id)) }
      return
    }
    store(k)
    guard let id = k.id else { return }
    var frames = k.frames.filter { $0.file != nil }
    var end = min(k.last + 0.1, k.born + Self.maxSeconds)
    func length(_ i: Int) -> Double { (i + 1 < frames.count ? frames[i + 1].at : end) - frames[i].at }

    // One or two changes, or only right at the start (a squashed video sharpening up), isn't movement:
    // keep the picture that stayed longest.
    if frames.count < 3 || (end - k.born >= 1 && frames.filter { $0.at - k.born >= 0.4 }.count < 2) {
      if let best = frames.indices.max(by: { length($0) < length($1) }) { frames = [frames[best]] }
    }
    let loop = frames.count > 2 ? Self.loopLength(frames, end: end) : nil
    if let loop {
      frames = frames.filter { $0.at < k.born + loop - 0.05 }
      end = k.born + loop
    }
    let new = Kept(
      id: id, ratio: Double(k.box.w) / Double(k.box.h), opened: k.seen.opened, moving: frames.count > 1, loop: loop != nil,
      seconds: end - k.born, thumbs: frames.map(\.thumb)
    )
    if frames.isEmpty || !isBest(new) {
      try? fm.removeItem(at: partial(id))
      return
    }

    let used = Set(frames.compactMap(\.file))
    for f in k.frames { if let file = f.file, !used.contains(file) { try? fm.removeItem(at: partial(id).appendingPathComponent(file)) } }
    let meta: [String: Any] = [
      "version": 2,
      "source": "tiktok",
      "createdAt": Int(Date().timeIntervalSince1970 * 1000),
      "at": k.born,
      "opened": new.opened,
      "loop": new.loop,
      "width": k.box.w,
      "height": k.box.h,
      "frames": frames.indices.map { i -> [String: Any] in ["file": frames[i].file ?? "", "ms": max(50, Int((length(i) * 1000).rounded()))] },
    ]
    // The folder gets its real name last, so STYX never sees a half-written capture.
    guard let json = try? JSONSerialization.data(withJSONObject: meta),
          (try? json.write(to: partial(id).appendingPathComponent("capture.json"))) != nil,
          (try? fm.moveItem(at: partial(id), to: folder.appendingPathComponent(id, isDirectory: true))) != nil else { return }
    kept.append(new)
    onCatch()
  }

  /// The same sticker often shows up twice (in the list, then tapped open): keep only the better take.
  private func isBest(_ new: Kept) -> Bool {
    guard let i = kept.firstIndex(where: { Self.same($0, new) }) else { return true }
    let old = kept[i]
    let better = new.moving != old.moving ? new.moving
      : new.loop != old.loop ? new.loop
      : new.opened != old.opened ? new.opened
      : new.seconds > old.seconds * 1.5
    guard better else { return false }
    try? FileManager.default.removeItem(at: folder.appendingPathComponent(old.id, isDirectory: true))
    kept.remove(at: i)
    return true
  }
}

// MARK: - Reading captures back

enum CaptureFolder {
  /// [{ id, createdAt, at, opened, source, frames: [{ uri, ms }] }], in the order they were caught.
  static func list(_ folder: URL) -> [[String: Any]] {
    guard let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return [] }
    var out: [[String: Any]] = []
    for name in names where !name.hasPrefix(".") {
      let dir = folder.appendingPathComponent(name, isDirectory: true)
      guard let data = try? Data(contentsOf: dir.appendingPathComponent("capture.json")),
            let meta = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
            let frames = meta["frames"] as? [[String: Any]] else { continue }
      out.append([
        "id": name,
        "createdAt": meta["createdAt"] as? Double ?? 0,
        "at": meta["at"] as? Double ?? 0,
        "opened": meta["opened"] as? Bool ?? true,
        "source": meta["source"] as? String ?? "tiktok",
        "frames": frames.compactMap { f -> [String: Any]? in
          guard let file = f["file"] as? String else { return nil }
          return ["uri": dir.appendingPathComponent(file).absoluteString, "ms": f["ms"] as? Double ?? 100]
        },
      ])
    }
    return out.sorted {
      let a = $0["createdAt"] as? Double ?? 0, b = $1["createdAt"] as? Double ?? 0
      return a != b ? a < b : ($0["at"] as? Double ?? 0) < ($1["at"] as? Double ?? 0)
    }
  }
}

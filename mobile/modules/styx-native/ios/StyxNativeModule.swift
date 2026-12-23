import ExpoModulesCore
import ReplayKit
import SDWebImage
import SDWebImageWebPCoder
import UIKit
import Vision
import CoreImage

final class StyxError: Exception, @unchecked Sendable {
  private let message: String
  init(_ message: String) {
    self.message = message
    super.init()
  }
  override var reason: String { message }
}

/// Accepts "file:///…" (percent-encoded or not) and bare "/var/…" paths, as different pickers hand out both.
func localPath(_ uri: String) -> String? {
  if uri.hasPrefix("/") { return uri }
  if let url = URL(string: uri), url.isFileURL { return url.path }
  if uri.hasPrefix("file://") { return String(uri.dropFirst("file://".count)).removingPercentEncoding }
  return nil
}

public class StyxNativeModule: Module {
  private var captureObserver: NSObjectProtocol?
  private var broadcastObserver: NSObjectProtocol?
  private var scanner: RecordingScanner?

  public func definition() -> ModuleDefinition {
    Name("StyxNative")

    // Back Tap: the "Cut Sticker with STYX" Shortcuts action (StyxAppIntents.swift) drops a file here.
    Events("onPendingCapture", "onBroadcastCapture", "onScanProgress")

    OnCreate {
      BroadcastInbox.listenForCaptures()
    }

    OnStartObserving {
      self.captureObserver = NotificationCenter.default.addObserver(
        forName: Notification.Name("StyxPendingCapture"), object: nil, queue: .main
      ) { [weak self] _ in
        self?.sendEvent("onPendingCapture", [:])
      }
      self.broadcastObserver = NotificationCenter.default.addObserver(
        forName: BroadcastInbox.capturedNotification, object: nil, queue: .main
      ) { [weak self] _ in
        self?.sendEvent("onBroadcastCapture", [:])
      }
    }

    OnStopObserving {
      for observer in [self.captureObserver, self.broadcastObserver].compactMap({ $0 }) {
        NotificationCenter.default.removeObserver(observer)
      }
      self.captureObserver = nil
      self.broadcastObserver = nil
    }

    // Live capture: opens iOS's "Start Broadcast" sheet with STYX's capture extension preselected.
    AsyncFunction("showBroadcastPicker") { () async in
      await BroadcastInbox.showPicker()
    }

    // Stickers the capture extension saved: [{ id, createdAt, source, frames: [{ uri, ms }] }], oldest first.
    Function("listBroadcastCaptures") { () -> [[String: Any]] in
      BroadcastInbox.list()
    }

    Function("removeBroadcastCapture") { (id: String) in
      BroadcastInbox.remove(id)
    }

    // Finds the stickers in a saved screen recording. Same shape of captures as above; they stay on disk
    // until the next scan.
    AsyncFunction("scanRecording") { (uri: String) async throws -> [String: Any] in
      guard let path = localPath(uri) else { throw StyxError("Couldn't open that video.") }
      self.scanner?.stop()
      let scans = FileManager.default.temporaryDirectory.appendingPathComponent("Scans", isDirectory: true)
      try? FileManager.default.removeItem(at: scans)
      let scanner = RecordingScanner(folder: scans.appendingPathComponent(UUID().uuidString, isDirectory: true))
      self.scanner = scanner
      do {
        let verdict = try await scanner.scan(URL(fileURLWithPath: path)) { [weak self] progress, found in
          self?.sendEvent("onScanProgress", ["progress": progress, "found": found])
        }
        return ["reason": verdict.rawValue, "captures": CaptureFolder.list(scanner.folder)]
      } catch {
        throw StyxError("Couldn't read that video.")
      }
    }

    // Ends the scan early; scanRecording then returns what it has so far.
    Function("stopScan") {
      self.scanner?.stop()
    }

    // Frames -> one 512x512 animated WebP under WhatsApp's 500 KB limit. Returns a file URI.
    AsyncFunction("buildAnimatedSticker") { (frameUris: [String], durationsMs: [Double]) async throws -> String in
      try AnimatedSticker.build(frameUris: frameUris, durationsMs: durationsMs)
    }

    Function("takePendingCapture") { () -> String? in
      let defaults = UserDefaults.standard
      let uri = defaults.string(forKey: "styx.pendingCapture")
      defaults.removeObject(forKey: "styx.pendingCapture")
      return uri
    }

    // Tap-to-cut-out. Returns a transparent PNG of the thing under the user's finger.
    AsyncFunction("liftSubject") { (uri: String, x: Double, y: Double) async throws -> String in
      guard #available(iOS 17.0, *) else {
        throw StyxError("Tap-to-cut-out needs iOS 17 or newer. Use the square crop instead.")
      }
      return try StickerCutter.lift(fileUri: uri, x: x, y: y)
    }

    AsyncFunction("isWhatsAppInstalled") { () async -> Bool in
      await MainActor.run { UIApplication.shared.canOpenURL(WhatsApp.url) }
    }

    // Builds a WhatsApp sticker pack and hands it to WhatsApp, which then asks the user to confirm.
    // `animated`: WhatsApp packs are all-still or all-moving; moving stickers are already finished WebPs.
    AsyncFunction("sendToWhatsApp") { (identifier: String, name: String, publisher: String, stickerUris: [String], animated: Bool) async throws in
      let payload = try WhatsApp.buildPayload(identifier: identifier, name: name, publisher: publisher, stickerUris: stickerUris, animated: animated)
      try await WhatsApp.send(payload)
    }
  }
}

// MARK: - Cut-out

@available(iOS 17.0, *)
enum StickerCutter {
  static func lift(fileUri: String, x: Double, y: Double) throws -> String {
    guard let path = localPath(fileUri), let source = UIImage(contentsOfFile: path) else {
      throw StyxError("Couldn't open that image.")
    }
    let full = try upright(source)

    // Look only at a window around the tap. On a busy screenshot (avatars, text, buttons)
    // this makes the sticker the obvious "subject" instead of the whole UI.
    let side = Double(min(full.width, full.height)) * 0.6
    let cx = x * Double(full.width), cy = y * Double(full.height)
    let window = CGRect(x: cx - side / 2, y: cy - side / 2, width: side, height: side)
      .intersection(CGRect(x: 0, y: 0, width: full.width, height: full.height)).integral
    guard let crop = full.cropping(to: window) else { throw StyxError("Tap inside the picture.") }
    let tapInCrop = CGPoint(x: (cx - window.minX) / window.width, y: (cy - window.minY) / window.height)

    let request = VNGenerateForegroundInstanceMaskRequest()
    let handler = VNImageRequestHandler(cgImage: crop, options: [:])
    try handler.perform([request])
    guard let result = request.results?.first, !result.allInstances.isEmpty else {
      throw StyxError("Couldn't find a sticker there. Try tapping right on it, or use the square crop.")
    }

    let instances = instanceNear(tapInCrop, in: result)
    let masked = try result.generateMaskedImage(ofInstances: instances, from: handler, croppedToInstancesExtent: true)
    let ciImage = CIImage(cvPixelBuffer: masked)
    guard let cg = CIContext().createCGImage(ciImage, from: ciImage.extent) else { throw StyxError("Cut-out failed.") }
    guard let png = UIImage(cgImage: cg).pngData() else { throw StyxError("Couldn't save the cut-out.") }

    let out = FileManager.default.temporaryDirectory.appendingPathComponent("cutout-\(UUID().uuidString).png")
    try png.write(to: out)
    return out.absoluteString
  }

  /// The instance label under the tap, searching outward a little because fingers are fat.
  private static func instanceNear(_ p: CGPoint, in result: VNInstanceMaskObservation) -> IndexSet {
    let mask = result.instanceMask
    CVPixelBufferLockBaseAddress(mask, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(mask, .readOnly) }
    let w = CVPixelBufferGetWidth(mask), h = CVPixelBufferGetHeight(mask)
    let rowBytes = CVPixelBufferGetBytesPerRow(mask)
    guard let base = CVPixelBufferGetBaseAddress(mask)?.assumingMemoryBound(to: UInt8.self) else { return result.allInstances }
    let px = Int(p.x * Double(w)), py = Int(p.y * Double(h))
    let radius = max(w, h) / 12
    var r = 0
    while r <= radius {
      for dy in stride(from: -r, through: r, by: max(1, r)) {
        for dx in stride(from: -r, through: r, by: max(1, r)) {
          let sx = min(w - 1, max(0, px + dx)), sy = min(h - 1, max(0, py + dy))
          let label = Int(base[sy * rowBytes + sx])
          if label != 0 { return IndexSet(integer: label) }
        }
      }
      r += max(1, radius / 6)
    }
    return result.allInstances
  }

  private static func upright(_ image: UIImage) throws -> CGImage {
    if image.imageOrientation == .up, let cg = image.cgImage { return cg }
    let format = UIGraphicsImageRendererFormat()
    format.scale = image.scale
    let redrawn = UIGraphicsImageRenderer(size: image.size, format: format).image { _ in image.draw(at: .zero) }
    guard let cg = redrawn.cgImage else { throw StyxError("Couldn't read that image.") }
    return cg
  }
}

// MARK: - WhatsApp

/// Mirrors WhatsApp's open-source iOS sample (github.com/WhatsApp/stickers, Interoperability.swift):
/// the pack goes on the pasteboard as JSON, then WhatsApp is opened and imports it after the user confirms.
enum WhatsApp {
  static let url = URL(string: "whatsapp://stickerPack")!
  static let pasteboardType = "net.whatsapp.third-party.sticker-pack"

  static let canvas: CGFloat = 512
  static let margin: CGFloat = 16      // WhatsApp's guidelines ask for a 16px margin
  static let maxStickerBytes = 100 * 1024
  static let maxTrayBytes = 50 * 1024

  static let maxAnimatedBytes = 500 * 1024

  static func buildPayload(identifier: String, name: String, publisher: String, stickerUris: [String], animated: Bool) throws -> Data {
    guard (3...30).contains(stickerUris.count) else {
      throw StyxError("WhatsApp packs need 3 to 30 stickers (this one has \(stickerUris.count)).")
    }
    let files = try stickerUris.map { uri -> Data in
      guard let path = localPath(uri), let data = FileManager.default.contents(atPath: path) else { throw StyxError("A sticker file is missing.") }
      return data
    }
    // First frame only: good enough for the pack icon, and the only thing UIImage needs here.
    let images = try files.map { data -> UIImage in
      guard let img = SDImageWebPCoder.shared.decodedImage(with: data, options: [.decodeFirstFrameOnly: true]) ?? UIImage(data: data) else {
        throw StyxError("A sticker file is damaged.")
      }
      return img
    }
    let stickers = try zip(files, images).map { data, img -> [String: Any] in
      if animated {
        guard data.count <= maxAnimatedBytes else { throw StyxError("A moving sticker is over WhatsApp's 500 KB limit.") }
        return ["image_data": data.base64EncodedString(), "emojis": ["😀"]]
      }
      return ["image_data": try webp(fit(img, side: canvas, margin: margin)).base64EncodedString(), "emojis": ["😀"]]
    }
    guard let tray = fit(images[0], side: 96, margin: 4).pngData(), tray.count <= maxTrayBytes else {
      throw StyxError("Couldn't make the pack icon.")
    }
    let json: [String: Any] = [
      "identifier": identifier,
      "name": name,
      "publisher": publisher,
      "tray_image": tray.base64EncodedString(),
      "ios_app_store_link": "",
      "android_play_store_link": "",
      "animated_sticker_pack": animated,
      "stickers": stickers,
    ]
    return try JSONSerialization.data(withJSONObject: json)
  }

  static func send(_ payload: Data) async throws {
    try await MainActor.run {
      guard UIApplication.shared.canOpenURL(url) else { throw StyxError("WhatsApp isn't installed on this iPhone.") }
      UIPasteboard.general.setItems(
        [[pasteboardType: payload]],
        options: [.localOnly: true, .expirationDate: Date(timeIntervalSinceNow: 60)]
      )
      UIApplication.shared.open(url)
    }
  }

  /// Aspect-fit onto a transparent square with a margin.
  static func fit(_ image: UIImage, side: CGFloat, margin: CGFloat) -> UIImage {
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    format.opaque = false
    let box = side - margin * 2
    let k = min(box / image.size.width, box / image.size.height)
    // Comment stickers are small on screen; when blowing them up, sharpen so they don't look mushy.
    let source = k > 1.5 ? sharpened(image) : image
    return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { ctx in
      ctx.cgContext.interpolationQuality = .high
      let size = CGSize(width: image.size.width * k, height: image.size.height * k)
      source.draw(in: CGRect(x: (side - size.width) / 2, y: (side - size.height) / 2, width: size.width, height: size.height))
    }
  }

  static func sharpened(_ image: UIImage) -> UIImage {
    guard let input = CIImage(image: image),
          let filter = CIFilter(name: "CISharpenLuminance") else { return image }
    filter.setValue(input, forKey: kCIInputImageKey)
    filter.setValue(0.5, forKey: kCIInputSharpnessKey)
    guard let output = filter.outputImage,
          let cg = CIContext().createCGImage(output, from: input.extent) else { return image }
    return UIImage(cgImage: cg, scale: image.scale, orientation: .up)
  }

  /// WebP under WhatsApp's 100 KB static limit, stepping quality down until it fits.
  static func webp(_ image: UIImage) throws -> Data {
    for quality in [0.9, 0.75, 0.6, 0.45, 0.3] {
      if let data = SDImageWebPCoder.shared.encodedData(with: image, format: .webP, options: [.encodeCompressionQuality: quality]),
         data.count <= maxStickerBytes {
        return data
      }
    }
    throw StyxError("A sticker is too detailed to fit WhatsApp's 100 KB limit.")
  }
}

// MARK: - Live capture (ReplayKit)

/// The capture extension (targets/broadcast) writes finished captures to the shared App Group folder
/// and pings us with a Darwin notification (the only signal that crosses process boundaries).
enum BroadcastInbox {
  static let appGroup = "group.com.fawxcr8tms.styx"
  static let capturedNotification = Notification.Name("StyxBroadcastCapture")
  private static var listening = false

  static var folder: URL? {
    FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup)?
      .appendingPathComponent("Captures", isDirectory: true)
  }

  static func listenForCaptures() {
    guard !listening else { return }
    listening = true
    CFNotificationCenterAddObserver(
      CFNotificationCenterGetDarwinNotifyCenter(), nil,
      { _, _, _, _, _ in
        DispatchQueue.main.async { NotificationCenter.default.post(name: BroadcastInbox.capturedNotification, object: nil) }
      },
      "com.fawxcr8tms.styx.captured" as CFString, nil, .deliverImmediately
    )
  }

  @MainActor
  static func showPicker() {
    let picker = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 1, height: 1))
    picker.preferredExtension = (Bundle.main.bundleIdentifier ?? "") + ".broadcast"
    picker.showsMicrophoneButton = false
    let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    window?.addSubview(picker)
    // Apple offers no API to open the sheet directly; pressing the picker's own button is the standard way.
    for case let button as UIButton in picker.subviews { button.sendActions(for: .allEvents) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2) { picker.removeFromSuperview() }
  }

  static func list() -> [[String: Any]] {
    folder.map(CaptureFolder.list) ?? []
  }

  static func remove(_ id: String) {
    guard let folder, !id.contains("/"), !id.hasPrefix(".") else { return }
    try? FileManager.default.removeItem(at: folder.appendingPathComponent(id, isDirectory: true))
  }
}

enum AnimatedSticker {
  static func build(frameUris: [String], durationsMs: [Double]) throws -> String {
    guard !frameUris.isEmpty, frameUris.count == durationsMs.count else { throw StyxError("No frames to animate.") }
    var frames: [(image: UIImage, ms: Double)] = try zip(frameUris, durationsMs).map { uri, ms in
      guard let path = localPath(uri), let img = UIImage(contentsOfFile: path) else { throw StyxError("A frame is missing.") }
      return (image: WhatsApp.fit(img, side: WhatsApp.canvas, margin: WhatsApp.margin), ms: ms)
    }
    // WhatsApp: 10 s max. Trim from the end.
    var total = 0.0
    frames = frames.filter { total += $0.ms; return total - $0.ms < 10_000 }

    // Shrink until it fits 500 KB: lower quality first, then drop every other frame (keeping the timing).
    for _ in 0..<4 {
      let sdFrames = frames.map { SDImageFrame(image: $0.image, duration: max(0.01, $0.ms / 1000)) }
      if let animated = SDImageCoderHelper.animatedImage(with: sdFrames) {
        for quality in [0.6, 0.45, 0.3, 0.2] {
          if let data = SDImageWebPCoder.shared.encodedData(with: animated, format: .webP, options: [.encodeCompressionQuality: quality]),
             data.count <= WhatsApp.maxAnimatedBytes {
            let out = FileManager.default.temporaryDirectory.appendingPathComponent("moving-\(UUID().uuidString).webp")
            try data.write(to: out)
            return out.absoluteString
          }
        }
      }
      guard frames.count > 1 else { break }
      frames = stride(from: 0, to: frames.count, by: 2).map { i in
        (image: frames[i].image, ms: frames[i].ms + (i + 1 < frames.count ? frames[i + 1].ms : 0))
      }
    }
    throw StyxError("This sticker moves too much to fit WhatsApp's 500 KB limit.")
  }
}

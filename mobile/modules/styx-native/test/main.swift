import CoreGraphics
import Foundation
import ImageIO

// Runs the app's real sticker spotter on the fake recordings and checks what it saves. On a Mac:
//
//   cd mobile/modules/styx-native
//   swiftc -O ios/StickerSpotter.swift ios/RecordingScanner.swift test/main.swift -o /tmp/spotter-test
//   /tmp/spotter-test test/recording.mp4 test/recording-small.mp4
//
// With any other video it just prints what it finds:  /tmp/spotter-test --show my-recording.mp4

struct Sticker {
  let name: String, opened: Bool, moving: Bool, width: Int, height: Int
  let seconds: ClosedRange<Double>?  // length of one loop
  let colour: (x: Double, y: Double, r: Int, g: Int, b: Int) // a flat spot in the picture, 0...1 from the top left
}

let expected = [
  Sticker(name: "chewing face, playing in the list", opened: false, moving: true, width: 360, height: 360, seconds: 1.5...1.7, colour: (0.05, 0.5, 0x5b, 0x3f, 0xb5)),
  Sticker(name: "cat, still", opened: false, moving: false, width: 270, height: 360, seconds: nil, colour: (0.05, 0.5, 0xc9, 0x8a, 0x00)),
  Sticker(name: "star, tapped open", opened: true, moving: true, width: 540, height: 540, seconds: 1.1...1.3, colour: (0.05, 0.5, 0x1b, 0x2a, 0x6b)),
]

func pixel(_ file: URL, _ x: Double, _ y: Double) -> (Int, Int, Int)? {
  guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else { return nil }
  var out = [UInt8](repeating: 0, count: 4)
  guard let context = CGContext(
    data: &out, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpace(name: CGColorSpace.sRGB)!,
    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue
  ) else { return nil }
  let w = Double(image.width), h = Double(image.height)
  context.draw(image, in: CGRect(x: -(x * w).rounded(.down), y: -((1 - y) * h).rounded(.down), width: w, height: h))
  return (Int(out[0]), Int(out[1]), Int(out[2]))
}

var problems = 0
func check(_ ok: Bool, _ what: String) {
  if !ok { problems += 1 }
  print(ok ? "    ok   \(what)" : "    FAIL \(what)")
}

let arguments = Array(CommandLine.arguments.dropFirst()), show = arguments.first == "--show"
for path in arguments where path != "--show" {
  let folder = FileManager.default.temporaryDirectory.appendingPathComponent("spotter-\(UUID().uuidString)", isDirectory: true)
  let began = Date()
  let verdict = try await RecordingScanner(folder: folder).scan(URL(fileURLWithPath: path)) { _, _ in }
  let captures = CaptureFolder.list(folder)
  print("\(path): \(verdict.rawValue), \(captures.count) stickers in \(String(format: "%.1f", Date().timeIntervalSince(began))) s")

  for (i, c) in captures.enumerated() {
    let id = c["id"] as? String ?? "", frames = c["frames"] as? [[String: Any]] ?? []
    let meta = try JSONSerialization.jsonObject(with: Data(contentsOf: folder.appendingPathComponent("\(id)/capture.json"))) as? [String: Any] ?? [:]
    let w = meta["width"] as? Int ?? 0, h = meta["height"] as? Int ?? 0, opened = c["opened"] as? Bool ?? false
    let seconds = frames.reduce(0) { $0 + ($1["ms"] as? Double ?? 0) } / 1000
    print("  \(i + 1). \(opened ? "opened" : "in list"), \(frames.count) frames, \(String(format: "%.2f", seconds)) s, \(w)x\(h), at \(String(format: "%.1f", c["at"] as? Double ?? 0)) s")
    guard !show, i < expected.count else { continue }

    let e = expected[i]
    print("    \(e.name)")
    check(opened == e.opened, "opened or in the list")
    check(e.moving ? frames.count >= 8 : frames.count == 1, "moving or still")
    check(abs(w - e.width) <= 6 && abs(h - e.height) <= 6, "whole sticker, nothing else: \(e.width)x\(e.height)")
    if let range = e.seconds { check(range.contains(seconds), "exactly one loop") }
    let files = frames.compactMap { ($0["uri"] as? String).flatMap { URL(string: $0) } }
    check(files.count == frames.count && files.allSatisfy { FileManager.default.fileExists(atPath: $0.path) }, "every picture is on disk")
    let want = e.colour
    if let first = files.first, let (r, g, b) = pixel(first, want.x, want.y) {
      check(max(abs(r - want.r), abs(g - want.g), abs(b - want.b)) <= 14, "right colours: got \(r),\(g),\(b), drawn as \(want.r),\(want.g),\(want.b)")
    } else {
      check(false, "picture opens")
    }
  }
  if !show { check(captures.count == expected.count, "\(expected.count) stickers, each saved once") }
  let leftovers = (try? FileManager.default.contentsOfDirectory(atPath: folder.path))?.filter { $0.hasPrefix(".") } ?? []
  check(leftovers.isEmpty, "no half-finished folders left behind")
  try? FileManager.default.removeItem(at: folder)
}
print(problems == 0 ? "All good." : "\(problems) problem(s).")
exit(problems == 0 ? 0 : 1)

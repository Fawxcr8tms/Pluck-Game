import AppIntents
import Foundation

/// "Cut Sticker with STYX" — a Shortcuts action.
/// Paired with "Take Screenshot" and bound to Back Tap, it gives:
/// double-tap the back of the iPhone -> STYX opens on that screen -> tap the sticker.
///
/// It lives in the app target (not the Expo module) because Shortcuts only discovers
/// App Intents that are compiled into the app itself.
@available(iOS 16.0, *)
struct CutStickerIntent: AppIntent {
  static let title: LocalizedStringResource = "Cut Sticker with STYX"
  static let description = IntentDescription("Opens STYX on an image, ready for you to tap the sticker you want.")
  static let openAppWhenRun: Bool = true

  @Parameter(title: "Image", supportedTypeIdentifiers: ["public.image"], inputConnectionBehavior: .connectToPreviousIntentResult)
  var image: IntentFile

  @MainActor
  func perform() async throws -> some IntentResult {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("backtap-\(UUID().uuidString).png")
    try image.data.write(to: url)
    // Picked up by StyxNative.takePendingCapture(); the notification wakes JS if it's already running.
    UserDefaults.standard.set(url.absoluteString, forKey: "styx.pendingCapture")
    NotificationCenter.default.post(name: Notification.Name("StyxPendingCapture"), object: nil)
    return .result()
  }
}

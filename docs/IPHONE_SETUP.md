# Getting Pluck onto your iPhone

**The flow:** screenshot a comment → share the screenshot to Pluck → tap the sticker → Pluck cuts it out → once you have 3, tap **Send** and WhatsApp asks "Add to WhatsApp?".

Pluck includes its own native iPhone code (the cut-out and the WhatsApp hand-off), so **Expo Go can't run it**. You need a real build. Your options:

| | A. No computer (recommended for you) | B. With a Mac |
|---|---|---|
| Cost | **Apple Developer Program, $99/year.** Expo account is free; the free tier includes a limited number of cloud builds a month. | Free (Apple ID + Xcode) |
| Needs | iPhone + any browser (your iPad works) | A Mac with Xcode, a USB cable |
| How it reaches the phone | TestFlight app | Installed straight from Xcode |
| Catch | Apple's review of TestFlight *internal* testing is skipped, but the first upload still takes ~15–30 min to process | Free builds expire after **7 days**, then you reinstall |

There's no free *and* computer-free way to put a custom app on an iPhone. That's Apple's rule, not ours.

## Option A: cloud build + TestFlight (no computer)

You do the account steps (they need your identity and payment); the build commands can run from this cloud workspace.

1. **Join the Apple Developer Program**: developer.apple.com/programs → Enroll (sign in with your Apple ID, pay $99). Approval can take up to 48 hours.
2. **Create a free Expo account**: expo.dev/signup.
3. **Make an Expo access token**: expo.dev → Account settings → Access tokens → Create. Copy it.
4. **Add it to this environment as a secret** named `EXPO_TOKEN` (Claude can show you where; it's in the environment settings), then ask Claude to run the build.
5. Claude runs:
   ```bash
   cd mobile
   npx eas-cli build --platform ios --profile preview    # asks for Apple login once to create certificates
   npx eas-cli submit --platform ios --latest            # uploads to App Store Connect / TestFlight
   ```
   The first `build` needs your Apple ID login to create signing certificates. Do that step yourself in a terminal you control, or let EAS's web flow handle it: never paste your Apple password into a chat.
6. On your iPhone install **TestFlight** from the App Store, accept the invite email, install Pluck.

## Option B: Mac + Xcode (free, 7-day builds)

```bash
cd mobile
npm install && npx expo install --fix
npx expo prebuild --platform ios
npx expo run:ios --device          # pick your iPhone; sign with your free Apple ID in Xcode when asked
```
On the iPhone: Settings → General → VPN & Device Management → trust your developer certificate.

## Live capture (TikTok, moving stickers too)

1. In Pluck tap **🔴 Live** → **Start Broadcast**. A red pill appears at the top of the screen: Pluck is watching.
2. Open TikTok, open the comments, and **tap any sticker** so its preview sheet pops up. Hold it ~1 s (a moving one: let it play; up to 10 s is kept).
3. Open as many as you like. Each one is cut to its exact rectangle the moment the sheet appears.
4. Back in Pluck they appear in the vault (moving ones become animated WebP). Tap the red pill → Stop when done.
5. Still and moving stickers go into separate WhatsApp packs ("Pluck 1", "Pluck Moving 1"): WhatsApp doesn't allow mixing.

Everything is processed on the phone; nothing is uploaded. Recognition is tuned to **TikTok's light-mode sticker sheet** (the white pop-up). Dark mode, Instagram and Facebook use different pop-ups and aren't recognised yet.

## Using it (screenshots)

1. In Instagram/TikTok/Facebook, screenshot the comment with the sticker.
2. Tap the screenshot preview → Share → **Pluck** (first time: scroll the share row → More → enable Pluck).
3. Tap the sticker. On iOS 17+ it's cut out automatically; on iOS 16 you get a square crop.
4. Save. After your 3rd sticker, tap **Send** on the WhatsApp card → WhatsApp opens → **Add to WhatsApp**.
5. New stickers join the same pack (up to 30, then "Pluck 2" starts). Tap Send again to update the pack in WhatsApp.

Also works: long-press a sticker in Photos → **Copy** → in Pluck tap **📋 Paste**.

## Known gaps (honest list)

- **Compiles, but hasn't run on a real iPhone yet.** GitHub's Mac build (`.github/workflows/ios-compile-check.yml`) compiles everything, including the Swift cut-out/WhatsApp module, the Back Tap Shortcuts action and the Live capture extension, and checks all three are in the app. The sticker-finding rules were checked against a real TikTok screen recording on a computer, not yet on a phone. What it can't check is behaviour on a device: how good the cut-outs are, and whether WhatsApp accepts the pack.
- **WhatsApp always asks you to confirm.** No app can add stickers silently.
- **WhatsApp on iPad** may not accept third-party packs; this targets WhatsApp on iPhone.
- **Animated stickers** come out static from screenshots. Use Live capture for moving ones.
- **Live capture: TikTok light mode only** for now, and only stickers you open (tap) so the preview sheet shows. Stickers keep the sheet's white background (no cut-out yet).
- **Live capture needs a paid account or a Mac build.** Apple doesn't let free Apple IDs use App Groups (how the capture extension hands stickers to Pluck), so Option B's free signing may refuse it.

## Back Tap setup (one time, about 1 minute)

1. Open **Shortcuts** → **+** → add the action **Take Screenshot**.
2. Add the action **Cut Sticker with Pluck** (search "Pluck"). It picks up the screenshot automatically.
3. Name it "Pluck it" → Done.
4. **Settings → Accessibility → Touch → Back Tap → Double Tap → Pluck it.**

Now, anywhere (TikTok, Instagram, Facebook comments): **double-tap the back of the phone → tap the sticker.** It's cut out and saved; once your pack has 3+, it goes straight to WhatsApp (which asks you to confirm).

## Free compile check

`.github/workflows/ios-compile-check.yml` builds the app for the iPhone Simulator on GitHub's Macs with signing off, so it needs no Apple account. It proves the code compiles; it can't prove the cut-out or WhatsApp hand-off *behave* right on a real phone.

# Getting STYX onto your iPhone

**The flow:** record your screen while you pause on stickers in TikTok's comments → choose the recording in STYX → keep the ones you like → once you have 3, tap **Send** and WhatsApp asks "Add to WhatsApp?".

STYX includes its own native iPhone code (the cut-out and the WhatsApp hand-off), so **Expo Go can't run it**. You need a real build. Your options:

| | A. No computer (recommended for you) | B. With a Mac |
|---|---|---|
| Cost | **Apple Developer Program, $99/year.** Expo account is free; the free tier includes a limited number of cloud builds a month. | Free (Apple ID + Xcode) |
| Needs | iPhone + any browser (your iPad works) | A Mac with Xcode, a USB cable |
| How it reaches the phone | TestFlight app | Installed straight from Xcode |
| Catch | Apple's review of TestFlight *internal* testing is skipped, but the first upload still takes 15 to 30 min to process | Free builds expire after **7 days**, then you reinstall |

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
6. On your iPhone install **TestFlight** from the App Store, accept the invite email, install STYX.

## Option B: Mac + Xcode (free, 7-day builds)

```bash
cd mobile
npm install && npx expo install --fix
npx expo prebuild --platform ios
npx expo run:ios --device --configuration Release   # pick your iPhone; sign with your free Apple ID in Xcode when asked
```
On the iPhone: Settings → General → VPN & Device Management → trust your developer certificate.

## Using it

1. **Record.** Open Control Centre, tap the round record button (missing? add **Screen Recording** in Settings → Control Centre), then open TikTok comments in **light mode**.
2. **Pause on the good ones.** About two seconds per sticker, fully in view. Moving ones: let them play (up to 10 s is kept). You can also tap a sticker open for a bigger, sharper copy.
3. **Choose the recording.** In STYX tap **Choose a recording**, or share the video from Photos to STYX. It finds every sticker; tap the ones you don't want, then **Save**.
4. After your 3rd sticker, tap **Send** on the WhatsApp card → WhatsApp opens → **Add to WhatsApp**. New stickers join the same pack (up to 30, then "STYX 2" starts).

Still and moving stickers go into separate packs ("STYX 1", "STYX Moving 1"): WhatsApp doesn't allow mixing. Everything happens on the phone; nothing is uploaded.

### Or catch them live

Under the steps, **Or catch them live** → **Start Broadcast**. STYX watches while you scroll TikTok and grabs each sticker you pause on. Come back to STYX, stop the red pill, and tap **Pick yours**.

### Screenshots still work

They no longer have a button, but sharing a screenshot to STYX (or Back Tap, below) still opens the tap-to-cut screen. Good for Instagram and Facebook.

## Known gaps (honest list)

- **Compiles, but hasn't run on a real iPhone yet.** GitHub's Mac build (`.github/workflows/ios-compile-check.yml`) compiles everything, including the Swift cut-out/WhatsApp module, the Back Tap Shortcuts action and the Live capture extension, and checks all three are in the app. It also runs the real sticker finder on a fake TikTok recording (`mobile/modules/styx-native/test`). The same rules were checked against a real TikTok recording in the web demo, not yet on a phone. What it can't check is behaviour on a device: how good the cut-outs are, and whether WhatsApp accepts the pack.
- **WhatsApp always asks you to confirm.** No app can add stickers silently.
- **WhatsApp on iPad** may not accept third-party packs; this targets WhatsApp on iPhone.
- **Moving stickers** only come from recordings or live. A screenshot is always still.
- **TikTok in light mode only.** STYX looks for the white comment panel. Dark mode, Instagram and Facebook aren't recognised yet. Stickers keep their white background (no cut-out yet).
- **Free signing (Option B) may complain about App Groups.** Catching live and the share sheet rely on them, and free Apple IDs may not be allowed to. Choosing a saved recording doesn't need them, so those two can be left out of a test build.

## Back Tap setup (one time, about 1 minute)

1. Open **Shortcuts** → **+** → add the action **Take Screenshot**.
2. Add the action **Cut Sticker with STYX** (search "STYX"). It picks up the screenshot automatically.
3. Name it "Grab it" → Done.
4. **Settings → Accessibility → Touch → Back Tap → Double Tap → Grab it.**

Now, anywhere (TikTok, Instagram, Facebook comments): **double-tap the back of the phone → tap the sticker.** It's cut out and saved; once your pack has 3+, it goes straight to WhatsApp (which asks you to confirm).

## Free compile check

`.github/workflows/ios-compile-check.yml` builds the app for the iPhone Simulator on GitHub's Macs with signing off, so it needs no Apple account. It proves the code compiles; it can't prove the cut-out or WhatsApp hand-off *behave* right on a real phone.

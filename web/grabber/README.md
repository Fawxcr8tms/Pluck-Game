# The grabber

Everything STYX knows about TikTok lives in this folder. Nothing outside it needs to change when TikTok does.

| File | Job |
|---|---|
| `spotter.js` | Finds stickers in a frame and follows them over time. **The only file that knows TikTok's layout.** |
| `recording.js` | Plays the video and feeds frames to the spotter. Has the contract the rest of the app uses. |
| `encode.js` | Turns captured frames into animated PNG and GIF. |

## If TikTok changes its look

Work through these in `spotter.js`, in order:

1. **The panel** (`findStickers`, step 1). Looks for the tallest band with white side margins. `235` is how white counts as white. Dark mode would start here.
2. **Sticker size** (`findStickers`, step 2). As a share of screen width: 0.25 to 0.36 in the comment list, 0.38 to 0.62 when tapped open and centred.
3. **Cut-off stickers** (`trueEdges`). Whole stickers have rounded, white corners. `line < 249` spots the hairline above the comment bar.
4. **Timing** (`settle`). A sticker in the list has to stay put for 0.8 s, an opened one 0.1 s.

Then run `npm test`. It feeds the spotter a made-up TikTok recording (`test/recording.mp4`, cartoon stickers, no real people) and checks that it finds all three. For a real change, make a fresh screen recording and try that in the page too.

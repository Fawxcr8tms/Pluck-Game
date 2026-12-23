# STYX

**Catch the stickers in TikTok's comments.** Record your screen, pause on the good ones, give STYX the recording. It cuts out every sticker it sees, moving ones included.

STYX is a web app (PWA): it runs in the browser on any phone and can be added to the Home Screen. There is no app store version.

| What | Price | You get |
|---|---|---|
| Free | R0 | 1 grab a day, back at midnight SAST |
| Top-up | R20 once-off | 20 credits, as often as you like |
| Unlimited | R50 once-off | No counting (quiet fair-use limit: 60 an hour, 300 a day) |

One grab saves one sticker, still or moving. Scanning a recording is free.

**Putting it online: [docs/SETUP.md](docs/SETUP.md)**

## Where things are

| Folder | What |
|---|---|
| `web/` | The app. Plain files, no build step |
| `web/grabber/` | The sticker grabber, on its own. [What to change if TikTok changes](web/grabber/README.md) |
| `web/plans.js` | Prices and limits, read by the page and the server |
| `server/` | The API: balances, PayFast checkout, PayFast webhook. One Cloudflare Worker |
| `supabase/schema.sql` | The database: tables, rules, and the functions that move credits |
| `test/` | `npm test`: the server on a real Postgres, and the grabber on a made-up recording |

## On a computer

```bash
npm install
npm test
cp .dev.vars.example .dev.vars   # then fill in Supabase
npm run dev                      # http://localhost:8787
npm run demo                     # dist/demo.html: one file, pretend payments
```

## Good to know

- **The video never leaves the device.** Scanning happens in the browser. The server only hears "this wallet wants 3 stickers".
- **So the limit is honest, not bulletproof.** The server decides every balance, but the scan itself runs on the visitor's phone. Someone who edits the page's code can skip the asking. Closing that gap means uploading people's videos and paying to process them.
- **Stickers live on the device** that caught them. Clearing the browser clears them.
- **Light mode and phone layout only** for now.
- **No accounts.** Each browser gets a wallet code. The database stores a hash of it, never the code.
- The old iPhone app is in the git history, up to commit `97db27d`.

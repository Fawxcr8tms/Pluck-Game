# Putting STYX online

Everything here works from an iPad. Do the steps in order: the site works after step 2, and earns after step 4.

## 1. Supabase (balances)

1. Make a project at supabase.com. The free plan is enough to start.
2. Open **SQL Editor**, paste all of [`supabase/schema.sql`](../supabase/schema.sql), press **Run**.
3. Open **Settings > API Keys** and copy a **secret key** (`sb_secret_...`). Copy the **project URL** too (`https://something.supabase.co`).

The secret key opens the whole database. It only ever goes into Cloudflare (step 3), never into the code or a chat.

## 2. Cloudflare (the website)

1. In the Cloudflare dashboard open **Workers & Pages**, create an application and import this GitHub repository.
2. Name it `styx`. It has to match the `name` in `wrangler.jsonc`.
3. Leave the build command empty. The deploy command is `npx wrangler deploy`, which is the default.
4. Deploy. You get a link ending in `workers.dev`. A domain of your own can be added later.

Without settings, STYX runs with a free grab a day kept in the browser, and no payments.

## 3. The settings

In the Worker: **Settings > Variables and Secrets > Add**. Choose type **Secret** for each one. (Not "Build variables": those are for something else.)

| Name | Value |
|---|---|
| `SUPABASE_URL` | Your project URL |
| `SUPABASE_SECRET_KEY` | `sb_secret_...` |
| `PAYFAST_MODE` | `sandbox` to test, `live` for real money. Anything but `live` means sandbox |
| `PAYFAST_MERCHANT_ID` | From your PayFast dashboard |
| `PAYFAST_MERCHANT_KEY` | From your PayFast dashboard |
| `PAYFAST_PASSPHRASE` | The salt passphrase you set in PayFast. Required: STYX won't take payments without one |

Press **Deploy** to apply them.

## 4. PayFast (money)

1. **Test first.** Make a free account at sandbox.payfast.co.za, set a **Salt Passphrase** in its settings, and use its ID, key and passphrase with `PAYFAST_MODE` = `sandbox`. Buy a top-up in STYX. No real money moves, and the credits should appear within seconds.
2. **Then go live.** Use your real account's ID, key and passphrase and set `PAYFAST_MODE` to `live`. Buy one R20 top-up yourself to be sure.

Don't leave a public site in sandbox mode: anyone can "pay" with test money and get real credits.

The test account in PayFast's own docs (10000100) has a passphrase that no longer works. Use your own sandbox account.

### What STYX sends to PayFast

A form posted to `https://www.payfast.co.za/eng/process` (or `sandbox.payfast.co.za`), with these fields in this order:

| Field | Value |
|---|---|
| `merchant_id`, `merchant_key` | Yours |
| `return_url` | `https://YOUR-SITE/?paid=<order id>` |
| `cancel_url` | `https://YOUR-SITE/?cancelled=1` |
| `notify_url` | `https://YOUR-SITE/api/payfast/itn` |
| `m_payment_id` | The order's ID in the `orders` table |
| `amount` | `20.00` or `50.00` |
| `item_name` | `STYX 20 sticker credits` or `STYX Unlimited` |
| `signature` | MD5 of all the above plus the passphrase |

There is nothing to fill in at PayFast for the webhook: every payment carries its own `notify_url`.

### What PayFast sends back (the ITN webhook)

`POST /api/payfast/itn`, form-encoded:

| Field | What STYX does with it |
|---|---|
| `m_payment_id` | Finds the order |
| `pf_payment_id` | Saved on the order, so a repeated notification changes nothing |
| `payment_status` | Only `COMPLETE` counts |
| `amount_gross` | Has to equal the order's price |
| `merchant_id` | Has to be yours |
| `signature` | Has to match, using your passphrase |
| `item_name`, `item_description`, `amount_fee`, `amount_net`, `custom_str1` to `5`, `custom_int1` to `5`, `name_first`, `name_last`, `email_address` | Used only to check the signature. Not stored |

STYX then asks PayFast itself (`/eng/query/validate`) whether it sent this, and only credits on `VALID`. PayFast also suggests checking the sender's address. STYX leaves that out: the signature, the callback and the amount already cover it, and address lists go stale and block real payments.

STYX answers 200 when it's done, 400 to a forgery, and 503 when it couldn't check, so PayFast tries again later. The sandbox only sends each notification once.

## What the database holds

| Table | One row per | Columns |
|---|---|---|
| `wallets` | Visitor who grabbed or paid | `id` (hash of the wallet code), `credits`, `unlimited`, `free_day`, `created_at` |
| `orders` | Payment started | `id`, `wallet_id`, `plan`, `cents`, `credits`, `unlimited`, `status`, `pf_payment_id`, `network`, `created_at`, `paid_at` |
| `grabs` | Sticker saved | `wallet_id`, `sticker_id`, `paid_with`, `network`, `created_at` |

`network` is a scrambled, daily-changing stand-in for the internet connection, for the fair-use limits. No names, emails, videos or stickers are stored.

## When something goes wrong

- **"I paid but got nothing."** Find the payment in PayFast, then look up its `m_payment_id` in `orders`. If `status` is `pending`, the notification never got through: check the Worker's logs for `ITN refused`. To credit it by hand, run this in the SQL Editor (amount in cents):
  ```sql
  select styx_paid('THE-ORDER-ID', 'THE-PF-PAYMENT-ID', 2000);
  ```
- **"I lost my wallet code."** The order row has the `wallet_id`. Have the customer open STYX on the new phone and start a top-up without paying, which creates a new order. Then, with both wallet IDs:
  ```sql
  select styx_restore('OLD-WALLET-ID', 'NEW-WALLET-ID');
  ```
- **`ITN needs a look` in the logs.** Money arrived that didn't match an order (wrong amount, or paid twice). Usually a refund.

## Changing prices

Edit `web/plans.js`. The page and the server both use it. PayFast's minimum is R5.

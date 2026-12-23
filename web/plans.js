/** What STYX sells and what it gives away. The page and the server both read this file, so prices live in one place. */
export const PLANS = {
  topup: { name: 'STYX 20 sticker credits', label: 'Top up', rand: 20, credits: 20, unlimited: false },
  unlimited: { name: 'STYX Unlimited', label: 'Unlimited', rand: 50, credits: 0, unlimited: true },
};

/** Free grabs a day (resets at midnight SAST), and the quiet fair-use limits. */
export const LIMITS = {
  freePerDay: 1,          // fixed in supabase/schema.sql too
  grabsPerHour: 60,       // per wallet, Unlimited included
  grabsPerDay: 300,       // per wallet, Unlimited included
  freePerNetworkPerDay: 100, // free grabs per internet connection. Generous, because phones on one mobile network share addresses
  ordersPerNetworkPerHour: 30,
};

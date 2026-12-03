# Several wallets per browser: wallet switcher (design, short)

**Intent.** A user who created a second wallet must be able to reopen the first one (for example to withdraw money
left in it) and come back, without clearing browser data. Reported case: new wallet and portfolio created, old wallet
still holds funds.

**Goals.** The browser remembers every wallet created or recovered on it. `/start` lists them; one tap opens a wallet
(dashboard if its setup is active, otherwise the setup step it is on). The dashboard links to the list. New passkeys get
a distinguishable name.

**Non-goals.** Sign-in on another device (needs a passkey-signed challenge verified over ERC-1271: approach B, later).
Removing a wallet from the list. Showing several portfolios at once.

**Anti-goals.** The dashboard must never show one wallet's data while signing owner actions with another wallet's passkey.

**Constraints.** No server sign-in change: opening an active wallet keeps using the browser-bound setup cookie
(`sf_setup_<wallet>`, one per wallet, 1 year) through `setupDestination`. Passkeys are bound to the hostname.

**Approaches.**
- A (picked by the user): a wallet list in this browser plus a switcher. Small, no server change; same-browser only.
- B: A plus passkey sign-in on any device. Fixes the new-device gap but touches auth and needs a spike first.
- C: a "use a different wallet" exit that forgets the stored wallet. Smallest, but every switch costs a passkey
  prompt and the user must guess between passkeys that all read "Steadyfolio".

**Design (A).**
- `lib/altana/browser.ts`: `steadyfolio.wallets` holds the list; `saveWallet` sets the current wallet (unchanged key
  `steadyfolio.wallet`, so every page keeps working) and adds it to the list in place. `useWallets` returns the list,
  with a current wallet saved before this change merged in.
- `/start`: with stored wallets, a "Your wallets" list (short address, value from the public holdings API, "Current"
  mark); tapping one makes it current and goes to `setupDestination`. Below: "Create a new wallet" and "Add a wallet
  you already have" (passkey recovery). The current wallet still opens its dashboard automatically, except on `/wallets`, the
  same list as its own route (reached from the dashboard; a query flag fails because the router keeps the visited
  `/start` state in a hidden Activity).
- Dashboard: the wallet chip in the top bar links to `/wallets`. `GET /api/portfolio` returns the signed-in
  `wallet`; when it differs from the browser's current wallet the dashboard hides owner actions and offers to open the
  current wallet instead.
- New passkeys are named `Steadyfolio · <date>`; existing passkeys keep their name.

**Builder's calls.** List order is creation order; values poll once a minute.

**Revision (2026-12-03, user decision after testing).** Showing every stored wallet confused users, so `/start` and
`/wallets` show only the current wallet. Another wallet comes back through "Add a wallet you already have" (its
passkey) or a new one is created. The stored list stays: it lets a listed wallet that never made a transaction (which
the SDK cannot recover from its passkey) still be opened.

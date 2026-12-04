# Token icons (design)

**Intent.** Assets are told apart by a name and a 10 px colour square (`.swatch`, `ASSET_COLOR`). Users recognise
tokens by their logos, as in every wallet and exchange they already use. A small icon next to each token name makes the
mix, the trades and the money forms quicker to read and the app friendlier. User request 2026-12-04, alongside the
withdraw-maximum spec.

**Goals.** One icon per asset (USDT, XAUt0, WBTC, WETH, CELO), shown wherever the user reads or picks a token.

**Non-goals.** No icon library or dependency, no remote image URLs, and no icons in charts or bars, where the colour
is the key. The landing animation (`rebalance-demo`) stays as it is.

## Icons

- **The token's own logo**, as wallets and Celoscan show it: Tether (USDT), Tether Gold (XAUt0), Wrapped Bitcoin
  (WBTC) and Wrapped Ether (WETH), not the plain Bitcoin and Ether marks, because the wallet holds the bridged
  tokens; the "Bitcoin" / "Ether" labels and the bridged-token disclosure stay. Celo for CELO.
- Taken from each project's official brand or press kit. Before committing, check each kit's usage terms and record
  the source URL and terms in `public/tokens/SOURCES.md`. If a kit forbids this use, fall back to a plain letter
  disc in `ASSET_COLOR` for that token.
- Stored as SVG in `public/tokens/{usdt,xaut0,wbtc,weth,celo}.svg`, served by us: no hotlinking, so no third-party
  request leaks a visitor's IP and a CDN outage can't break the page. Each file is read before it is committed and must
  contain no `<script>`, external references or embedded fonts. They render through `<img>`, which doesn't run
  scripts anyway.
- XAUt0 keeps the existing disclosure next to it: it tracks the world gold price, not physical gold.

## Component

`TokenIcon` in `app/_components/token-icon.tsx`, the only new code:

```tsx
export const TokenIcon = ({ asset, size = 16 }: { asset: AssetId; size?: number }) =>
  <img src={`/tokens/${asset.toLowerCase()}.svg`} alt="" width={size} height={size} className="token-icon" />;
```

- `alt=""`: the icon always sits next to the token's name, so screen readers read the name once.
- Fixed `width`/`height` reserve the space, so there is no layout shift.
- A plain `<img>`, not `next/image`: a 16 px local SVG gains nothing from the image optimiser.
- `.token-icon { flex: none; border-radius: 50%; vertical-align: -3px; }` in `app/globals.css`. Logos keep their
  own colours in dark mode. Check each one on `--surface` in both themes; give a logo a 1px `--line` ring only if it
  vanishes in dark mode.

## Where

| Place | File | Change |
|---|---|---|
| Your mix / holdings rows | `app/dashboard/page.tsx:142` | icon replaces the `.swatch`; the meter keeps the colour |
| Token permissions list | `app/dashboard/page.tsx:204` | icon before the name |
| Activity, each trade leg | `app/dashboard/page.tsx:178` | icon before `legText` (asset of the leg) |
| Withdraw review, each sell | `app/dashboard/actions.tsx` (review card) | icon before the amount |
| Withdraw waiting reasons | withdraw-maximum spec §3 | icon before each asset line |
| Send a token | `app/dashboard/actions.tsx:274` | `<option>` can't hold images: icon of the selected token beside the select |
| Preset options on `/plan` | `app/plan/page.tsx:59` | icon replaces the legend dot; the bar keeps colours |
| First-rebalance preview | `app/plan/preview.tsx:51` (order lines) | icon before "Buy/Sell …"; the bar legend keeps colour dots |
| Landing preset table header | `app/page.tsx:127` | icon above or beside each asset name |

16 px in rows, 20 px in the mix card on phones if 16 px reads too small at 390 px (decide on the screenshot).

## Tests and checks
- Unit: every `AssetId` has a file in `public/tokens/` (guards a typo or a new asset without an icon).
- Playwright on a local production build with mocked API, 1440 and 390 px, light and dark: every place in the table
  shows the right icon, no broken image (no 404 in the network log), no layout shift, no horizontal overflow.
- Refresh the README screenshots that show a changed screen (landing table, `/plan`).

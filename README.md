# SnarkBytes · Solana Market Desk

SnarkBytes gives Solana newsletter writers a market brief they can cite. Each brief shows how much USD trading volume changed in two sampled SOL/USDC pools around a headline, how the after-window compared with the same hours on prior days, and which pool contributed to the increase. The market desk also shows live ecosystem quotes, a price chart, and the news feed.

Built for the **Analytics, Data & Media** track of the December 2026 CoinGecko Long Tail hackathon. The repository started on December 2, 2026, and everything in it was built during the hackathon.

## How SnarkBytes assembles a market brief

1. **Discover.** Every five minutes, SnarkBytes reads CoinGecko's news for the assets it tracks. A story tagged SOL or USDC becomes a follow-up when its headline names the tagged asset and mentions Solana or SOL.
2. **Commit.** Before requesting pool data, SnarkBytes saves the market, formula, UTC windows, scheduling time and first check due time to disk. The plan covers three complete UTC hours before publication and three after it. If publication falls within an hour, that hour is skipped. The ticket distinguishes plans made before the window closed from those scheduled after it closed.
3. **Check.** Once those hours have closed, SnarkBytes takes the two highest-reserve SOL/USDC pools and fetches their hourly candles for those hours and the same hours on each of the previous seven days. It computes the change and where it falls in that usual range. A missing or repeated hour withholds the figure, and SnarkBytes tries again 15 minutes later.
4. **Return.** SnarkBytes rechecks every six hours for seven days. A changed observation becomes a new numbered edition, and earlier editions are kept.
5. **Log.** SnarkBytes records when each check was due and when it ran, including a late run after a restart. The home page lists active follow-ups from the saved schedule, so rotating headlines do not drop a pending check from that list. Each follow-up shows its recent log.

## An example result

"Solana tops blockchain app revenue with $85.75 million, surpasses Hyperliquid" (COINTURK NEWS, 2026-12-02 20:42 UTC). [On-chain data provided by GeckoTerminal](https://www.geckoterminal.com).
- SOL/USDC volume in the two sampled pools rose from $6.49M in the three hours before publication to $12.77M in the three hours after.
- On each of the previous seven days, the same hours ranged from $3.88M to $28.08M, so the rise was within the usual range.
- The sampled Orca pool contributed 98.9% of the combined increase.

So "trading doubled after the story" would overstate it. To replay a follow-up of your own, see [Read and share a market brief](#read-and-share-a-market-brief).

## Pool Brief, the command-line comparison

Pool Brief, the repository's first tool, answers a question a writer can check before publishing a headline: did the same token move by a similar amount in two pools? Enter a mint to generate a shareable HTML brief and a JSON record of the observations behind each figure. The six-hour price comparison still needs verification on live pools where the token is on the quote side.

## Open the live market desk

The market desk, saved brief and hourly inspection are Next.js App Router pages. The same local Node process serves the market API, streams news and runs scheduled checks.

Use Node 22.9+ and put your CoinGecko Pro/Analyst key in the local `.env` (see `.env.example`). From the repo root run:

```sh
npm ci
npm run build
npm start
```

Open <http://127.0.0.1:4367>. For local development, run `npm run dev` after `npm ci`. The server binds to loopback and keeps the key server-side.

**News desk.** The page opens on a terminal. Live Solana headlines are on the left, newest first, and the newest is selected. The middle charts the selected story's market from six hours before publication to six hours after it. A SOL story gets five-minute candles from the deepest SOL/USDC pool on Solana, chosen from the same pool listing the scheduled checks read. Another asset gets its global price, labelled as not a Solana pool. The story is pinned at its publication minute, and the three hours either side are shaded.

**What the market did** gives the price move in the three hours before publication and in the three hours after, so far while that window is open. It compares the absolute price changes on either side and shows the move since publication within the chart's window. Window boundaries need samples no more than 10 minutes old. An unfinished after-window is marked as provisional. A combined change under 0.25 percentage points counts as little movement.

The **evidence tape** below lists the largest trades of $50,000 or more in that pool within an hour of publication, each with a Solana Explorer link. CoinGecko's trade feed covers the past 24 hours and at most 300 trades, and the tape says when it no longer reaches the story's hour. The server admits only an exact, recent headline it observed. The selected chart refreshes once a minute while its window is open and the tab is visible. The server keeps a completed chart snapshot for up to six hours. [Pool candles](https://docs.coingecko.com/reference/pool-ohlcv-contract-address) · [Pool trades](https://docs.coingecko.com/reference/pool-trades-contract-address)

**SnarkBytes chat** routes supported questions to read-only CoinGecko tools using a deterministic parser. Try `What is the price of SOL?`, `24h volume of SOL`, `SOL 24h change` or `Trending Solana pools`. For listed ecosystem assets, enter a unique ticker or the CoinGecko ID. If multiple assets share a ticker, enter the ID. Prices and 24-hour changes and volumes use CoinGecko's aggregate across markets. Follow a coin lookup with “What about its volume?” or “And its change?”. Messages stay in the open page until reload. Unknown IDs and unsupported questions get an explicit response. [CoinGecko price API](https://docs.coingecko.com/reference/simple-price)

**Market data**, below the latest brief, opens with coins ranked by market cap. Switch between the largest 24-hour moves among the top 100 assets in CoinGecko’s Solana ecosystem category and trending Solana pools. Coin rows show USD price, daily change, volume and market cap. Select a coin to ask SnarkBytes about it. Market snapshots refresh every five minutes while the page is visible. **Live news** in the news desk shows a newest-first feed with market filters. Selecting a headline loads it into the desk, with its publisher link and any matching tracked observations.

While the page is visible, one shared server poll requests English headlines for SOL and up to three other highest-ranked assets in CoinGecko’s Solana ecosystem category about once a minute. A headline must name Solana or SOL and match the requested asset by CoinGecko tag and by name, ID or ticker in the title. The server retains up to 80 recent publisher URLs and merges them with tracked stories. Connected readers see updates through server-sent events. While you are scrolled into the list or working in it, new headlines wait behind **Show new stories**. The timestamp reports the last successful check. The stream disconnects when the page is hidden and reconnects when it is visible again. Publisher indexing times can vary. [CoinGecko news API](https://docs.coingecko.com/reference/news) · [CoinGecko markets API](https://docs.coingecko.com/reference/coins-markets)

**Check this headline.** Select a Live news headline to see which numerical claims the desk can check. It supports directly stated USD price, market cap and rolling 24-hour trading-volume levels and percentage changes for tagged assets in the Solana ecosystem. Percentage changes use a stated one-hour, 24-hour or seven-day window where supported. When the headline gives no window, the box labels its 24-hour comparison as an assumption. An explicit but unsupported window, supply figures and claims such as ETF inflows stay **Can’t check**.

Expand **Samples and match threshold** for the exact UTC samples and how close they must be to the stated number. A verdict needs a CoinGecko sample at or before publication and no more than 10 minutes old. Hourly observations can leave headlines without a verdict. A change comparison needs its earlier sample within five minutes before the corresponding start. Match tolerance is half the headline’s last displayed digit, with direction agreement for changes. CoinGecko aggregates these figures across covered markets, so this comparison does not establish chain-specific trading, causation or the truth of the full article. The publisher link leads to the original reporting. [CoinGecko historical chart data](https://docs.coingecko.com/reference/coins-id-market-chart-range)

The verdicts use fixed rules and templates. The desk saves derived checks by headline edition in the ignored local `out/headline-facts/` directory. **Market reaction** reads the existing scheduled SOL/USDC pool comparison when one exists and shows its status separately. An expandable **About** section uses the CoinGecko coin description. [CoinGecko coin profiles](https://docs.coingecko.com/reference/coins-id)

**Solana pools** loads up to six pools in CoinGecko trending order and refreshes every five minutes while the tab is visible. The server reuses the discovery response for up to one minute. Select a pool to find the hour that accounted for the largest share of its USD volume since midnight UTC or over the last 24 completed hours. The report shows ties and the underlying volumes. Missing hours or a zero total withhold the percentage. Before 01:00 UTC the calendar-day view has no completed hour. Results refer to the selected pool. The source panel lists the actual requests and retrieval time. [Trending pools](https://docs.coingecko.com/reference/trending-pools-network) · [Pool candles](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)

The hackathon desk focuses on Spot stories. DeFi, tokenized assets and derivatives are future scopes. Each needs a matching historical source for its core metrics, such as lending activity, reference prices or historical funding and open interest.

## Run the offline example

Use Node.js 22.9 or later. Run `npm test`, then `npm run demo`. Open the printed `out/demo-…/index.html` in a browser. No installation, account, server or key is needed. Open **Inspect source and observations** to reproduce either pool's move. The local fixture contains invented addresses, venues and prices with a known 27-percentage-point difference. Its results are labeled synthetic.

## How CoinGecko API is used

For a live run, create a local `.env` from `.env.example` if needed and set `COINGECKO_API_KEY` there using your project’s Pro/Analyst key. The live CLI and market desk contact CoinGecko. Run `npm run live -- <SOLANA_MINT_ADDRESS>`. It calls the fixed CoinGecko Pro API host from Node. Each successful two-pool run uses three GET requests. The static HTML and JSON contain public observations and source paths. Rates, errors or missing credentials never cause substitution of demo figures. Reports are unique snapshots under the ignored `out/` directory.

The first page of [top pools by token](https://docs.coingecko.com/reference/top-pools-contract-address) supplies pool addresses, base/quote relationships and reported reserves. The tool selects up to two pools with the highest positive reserves among those returned. It fetches [hourly candles](https://docs.coingecko.com/reference/pool-ohlcv-contract-address) for the selected mint in USD. It checks the token address in each chart's metadata. The public live report credits CoinGecko API.

## How Solana is used

All pool discovery, pool candle and pool trade requests use the `solana` network. The news desk charts five-minute candles from the SOL/USDC pool on Solana and lists that pool's largest trades around each SOL story, each linked to Solana Explorer. The desk also supports coin-level aggregate queries through the separate simple price endpoint. Selection uses the token's 32-byte mint address, including when it is the quote side of a pool. Each evidence record carries the mint and pool addresses. All market observations come through CoinGecko. The optional finality button reads a public transaction signature through Solana RPC. All market valuations come from CoinGecko.

## Reading a result

Both pools must have all six consecutive completed hourly candles with positive trading volume. The interval is fixed in UTC before fetching. For each pool, percent move = 100 × (last close ÷ first open − 1). The reported gap is the absolute difference between the two moves in percentage points. A single pool, invalid series or missing interval yields no comparison. Reported reserves describe the provider snapshot at inquiry time. They do not measure historical reserves, expected slippage or executable depth. Two pools can belong to the same venue. A price move confined to these observations cannot establish a market-wide move or its cause.

## What was built during the window

Started December 2, 2026 in a fresh repository. The reader, fixture, calculation checks, CLI and static renderer were written here. The entry uses CoinGecko’s Solana onchain data to produce a sourced comparison a writer can inspect before sharing.

Before submission: verify real responses for multiple mints, choose a real case with adequate coverage, record an independently checked result, provide a working demo, two to four screenshots or GIFs and a video of at most three minutes. [Event and track listings](https://superteam.fun/earn/hackathon/long-tail)

## Explore the charts

The **Solana ecosystem** strip at the top checks CoinGecko every minute while visible. The strip scrolls continuously and can be paused. It stops on hover or keyboard focus and respects reduced-motion preferences. Select its title to open the full ecosystem table. Selecting a quote opens a price question in SnarkBytes. Market cards refresh every five minutes. Price ribbons and hourly volume columns use a fixed depth in 3D mode. Switch to **Flat** to view the same underlying observations.

In **News**, open a tracked article to see its matched asset's available price samples within 12 hours before and after publication. The article time and chart times are in UTC. The line connects samples that are no more than three hours apart. SnarkBytes displays a message when nearby history is unavailable. The chart provides market context for the article. [CoinGecko historical prices](https://docs.coingecko.com/reference/coins-id-market-chart)

## Market coverage

Ask SnarkBytes **“News for SOL”** or use **Related headlines** on a coin answer. The Solana pools view includes network-level Solana reporting. The feed refreshes with the market view every five minutes while visible, and direct chat lookups request fresh coverage. Publisher links open the original articles. [CoinGecko news endpoint](https://docs.coingecko.com/reference/news)

## Automatic story tracking

While the local server runs, SnarkBytes checks news every five minutes for the first three assets in each market list, then further list members if needed and for Solana network news on the pools card. It follows up to three recent publisher URLs per market, ordered by publication time, and keeps previously seen articles eligible for seven days. Newer stories can displace older ones. A quiet category can show fewer than three. For these cards, the article must have the matching CoinGecko tag. Its headline must identify the tracked asset by name, ID or ticker and mention Solana or SOL. Each publisher link identifies a separate article. A headline edit on the same link is timestamped when observed.

Every minute the server batches the watched asset IDs into a CoinGecko USD quote request, including rolling 24-hour trading volume, market capitalization and provider observation times. The headline selects an aggregate metric where supported, including distance from the dollar peg for recognized USD stablecoins. Other stories show the tagged asset’s price as market context. These figures do not confirm a vote, launch, transaction or cause of a move. For price and peg stories, SnarkBytes also looks up the last sampled USD price at or before that article’s publication. It compares subsequent asset prices with that fixed, dated observation. Expand an observation to compare against the first fresh sample collected after publication. Missing, stale or out-of-order quotes leave the dated prior sample visible. Monitoring continues with the browser closed while the server is running. Atomic local snapshots in ignored `out/story-watch-v1.json` preserve the baseline across restarts. [CoinGecko news](https://docs.coingecko.com/reference/news) · [CoinGecko quotes](https://docs.coingecko.com/reference/simple-price)

## Read and share a market brief

The home page leads with the latest complete finding. **Open chart and sources** opens its dated edition. **Copy finding** copies the scope, observations, UTC windows and CoinGecko attribution as plain text. In News, **Explore trading around this story** opens the associated market comparison where available. The comparison measures trading around publication. Establishing cause requires separate evidence.

SnarkBytes selects up to two pools that contain **both exact mints**, ranked by reported USD reserves on page one of CoinGecko’s wrapped SOL pool listing. The pool page and both token addresses in each chart are checked. Discovery and chart responses can list the pair in different orders. As soon as two pools are selected, later checks pin that selection. Each pool needs three complete hourly USD volumes before publication and three after, skipping the hour straddling publication. A returned zero is valid. Missing or duplicate hours, a different pair or a missing second pool withhold the combined conclusion. Share of gains counts only positive changes in its denominator. The finding covers the sampled pools and windows. [CoinGecko pool candles](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)

While the local server runs, its minute scheduler follows eligible stories even after they rotate off the cards. It handles up to two due checks per tick. It retries sparse coverage or a provider failure after 15 minutes and rechecks completed observations every six hours during the seven-day monitoring period. Opening a card reads the saved result. The desk writes numbered editions atomically to the ignored local `out/claim-history-v2/` directory. A new measured result gets a new edition. A temporary API failure keeps the prior finding available. Edition links work on the machine hosting the desk, including after a restart. The files below keep a copy outside the desk.

Save **snarkbytes-claim.html** to share the dated, standalone reading view. Save **snarkbytes-evidence.json** to keep the original pool-selection response, candle responses, source paths, fetch times, formula version and result for your own replay. It holds CoinGecko’s own responses, which CoinGecko’s terms do not allow you to redistribute. With the checkout and Node installed, run the following offline from the repo root.

```sh
node src/replay-claim.mjs ~/Downloads/snarkbytes-evidence.json
```

Exit code 0 means the saved inputs reproduce the saved result. An independently authenticated source would be required to establish that those inputs came from CoinGecko. The label for a completed check is **Reproducible from CoinGecko data**.

### Read the Market pulse chart

Select **Open chart and sources** on a published volume finding. Its Market pulse uses the frozen edition’s hourly candles. Points show the USD close at the end of each interval for one identified pool; shading spans that hour’s reported low and high. Price marks require an unambiguous SOL orientation, a valid price range and positive volume. Stacked segments show reported USD turnover by pool. A triangle marks the article’s publication time. Rings identify the highest combined volume among the included hours, including ties. The publication hour is omitted when it straddles the window boundary.

Hover, focus or select a mark to inspect its dated source. Each evidence row links to that part of the numbered local edition. Exported HTML preserves the chart and the source rows for offline reading. Rechecks issue a new edition if plotted prices or measured volumes change. These candles support observations about trading; executable order-book depth, trader identity, motive and cryptographic attestation require separate evidence. [CoinGecko pool OHLCV specification](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)

### Inspect the swaps behind an hour

Open a saved Market pulse edition, select a volume bar or the busiest-hour ring, and choose **Inspect this hour** for a named pool. SnarkBytes fetches the CoinGecko pool trades for that edition’s UTC hour using inclusive bounds from the start second through the final second. It requests up to 300 records per page, follows the cursor to its explicit end and includes provider-flagged anomalous trades. Each distinct trade ID counts once. Multiple swaps can share one Solana transaction signature.

The inspection ranks swaps by reported USD value, totals their unrounded valuations, compares the sum with the edition’s saved candle and shows the share of the largest ten swaps (or all swaps if fewer than ten). A failed page, missing cursor metadata, malformed trade or conflicting duplicate yields partial coverage and withholds the total and percentage. Complete inspections are cached in the ignored local `out/trade-hours/` directory. The JSON download contains the source request, collection times, observed trade IDs, amounts and signatures. [CoinGecko historical pool trades](https://docs.coingecko.com/reference/pool-trades-contract-address-range)

Each swap links to Solana Explorer. **Check swap on Solana** looks up the selected trade row’s public signature at finalized commitment. It compares the Solana slot and reported block time with the CoinGecko slot and the selected UTC chart hour. For supported Orca Whirlpool swaps it also checks the exact pool account and both directed token amounts, including swaps routed through another program. If several rows or instructions could match, the result shows the ambiguity. Saved inspections without token amounts can still show transaction evidence. CoinGecko supplies the USD valuations. Public RPC can be rate limited or lack archival coverage. [Solana getTransaction](https://solana.com/developers/docs/rpc/http/gettransaction) · [Orca Whirlpools](https://github.com/orca-so/whirlpools)

The ticker and lists use CoinGecko’s Solana ecosystem category. Before requesting a coin’s quote, coverage or price history, the server checks that the ID is SOL or among the top 100 assets returned for that category. With an unavailable catalog, SOL is the available fallback. Saved stories and headlines stay, without new requests for their assets, until the catalog returns. Coin-level prices and volumes are CoinGecko aggregates across markets. Pool analytics use Solana data.

# Pool Brief · Long Tail Lab

Pool Brief is a research tool for people writing about Solana markets. It answers a question a writer can check before publishing a headline: did the same token move by a similar amount in two pools? Enter a mint to generate a shareable HTML brief and a JSON record of the observations behind each figure.

Built for the **Analytics, Data & Media** track of the December 2026 CoinGecko Long Tail hackathon. The offline example is runnable now. The six-hour price comparison still needs verification on live quote-side pools.

## Open the live market desk

With Node 22.9+ and your CoinGecko Pro/Analyst key in the local `.env` (see `.env.example`), run `npm start` and open <http://127.0.0.1:4367>. The server binds to loopback and keeps the key server-side.

**Vision chat** routes supported questions to read-only CoinGecko tools using a deterministic parser. Try `What is the price of BTC?`, `24h volume of ethereum`, `SOL 24h change` or `Trending Solana pools`. For another coin, enter its CoinGecko ID. Prices and 24-hour changes and volumes use CoinGecko's aggregate across markets. Follow a coin lookup with “What about its volume?” or “And its change?”. Messages stay in the open page until reload. Unknown IDs and unsupported questions get an explicit response. [CoinGecko price API](https://docs.coingecko.com/reference/simple-price)

**Market data**, below the chat, opens with coins ranked by market cap. Switch to the largest 24-hour moves among the top 100, stablecoins, DeFi, tokenized assets, or Solana pools. Coin rows show USD price, daily change, volume and market cap. Select a coin to ask Vision about it. All six summary cards load together and refresh every five minutes while the page is visible. The overview compares the last 24 hours. Select a market for its full list and chart. **News** opens a newest-first feed with market filters. Select a headline to open the publisher link, image when available, and any matching tracked observations. Open [the local news feed](http://127.0.0.1:4367/?view=news) directly.

While News is visible, one shared server poll checks CoinGecko’s latest 20 English news items about once a minute and pushes its snapshot to connected readers using server-sent events. The server retains up to 80 recent publisher URLs in memory and merges them with the desk’s tracked articles for display. Market filters use CoinGecko asset tags matched to the displayed market lists and the existing tracked articles. Updates appear at the top automatically. While reading further down or with a story open, select **Show new stories** to bring arrivals into view. The timestamp reports the last successful check. Closing News disconnects the stream; reopening it retrieves the latest snapshot. Publisher indexing times can vary. [CoinGecko news API](https://docs.coingecko.com/reference/news) If one source fails, the others can still update. [CoinGecko markets API](https://docs.coingecko.com/reference/coins-markets)

**Solana pools** loads up to six pools in CoinGecko trending order and refreshes every five minutes while the tab is visible. The server reuses the discovery response for up to one minute. Select a pool to find the hour that accounted for the largest share of its USD volume since midnight UTC or over the last 24 completed hours. The report shows ties and the underlying volumes. Missing hours or a zero total withhold the percentage. Before 01:00 UTC the calendar-day view has no completed hour. Results refer to the selected pool. The source panel lists the actual requests and retrieval time. [Trending pools](https://docs.coingecko.com/reference/trending-pools-network) · [Pool candles](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)

## Run the offline example

Use Node.js 22.9 or later. Run `npm test`, then `npm run demo`. Open the printed `out/demo-…/index.html` in a browser. No installation, account, server or key is needed. Open **Inspect source and observations** to reproduce either pool's move. The local fixture contains invented addresses, venues and prices with a known 27-percentage-point difference. Its results are labeled synthetic.

## How CoinGecko API is used

For a live run, create a local `.env` from `.env.example` if needed and set `COINGECKO_API_KEY` there using your project’s Pro/Analyst key. The live CLI and market desk contact CoinGecko. Run `npm run live -- <SOLANA_MINT_ADDRESS>`. It calls the fixed CoinGecko Pro API host from Node. Each successful two-pool run uses three GET requests. The static HTML and JSON contain public observations and source paths. Rates, errors or missing credentials never cause substitution of demo figures. Reports are unique snapshots under the ignored `out/` directory.

The first page of [top pools by token](https://docs.coingecko.com/reference/top-pools-contract-address) supplies pool addresses, base/quote relationships and reported reserves. The tool selects up to two pools with the highest positive reserves among those returned. It fetches [hourly candles](https://docs.coingecko.com/reference/pool-ohlcv-contract-address) for the selected mint in USD. It checks the token address in each chart's metadata. The public live report credits CoinGecko API.

## How Solana is used

All pool discovery and pool candle requests use the `solana` network. The desk also supports coin-level aggregate queries through the separate simple price endpoint. Selection uses the token's 32-byte mint address, including when it is the quote side of a pool. Each evidence record carries the mint and pool addresses. All market observations come through CoinGecko. The optional finality button reads a public transaction signature through Solana RPC. All market valuations come from CoinGecko.

## Reading a result

Both pools must have all six consecutive completed hourly candles with positive trading volume. The interval is fixed in UTC before fetching. For each pool, percent move = 100 × (last close ÷ first open − 1). The reported gap is the absolute difference between the two moves in percentage points. A single pool, invalid series or missing interval yields no comparison. Reported reserves describe the provider snapshot at inquiry time. They do not measure historical reserves, expected slippage or executable depth. Two pools can belong to the same venue. A price move confined to these observations cannot establish a market-wide move or its cause.

## What was built during the window

Started December 2, 2026 in a fresh repository. The reader, fixture, calculation checks, CLI and static renderer were written here. The entry uses CoinGecko’s Solana onchain data to produce a sourced comparison a writer can inspect before sharing.

Before submission: verify real responses for multiple mints, choose a real case with adequate coverage, record an independently checked result, provide a working demo, two to four screenshots or GIFs and a video of at most three minutes. [Event and track listings](https://superteam.fun/earn/hackathon/long-tail)

## Explore the charts

The **Latest prices** feed checks CoinGecko every minute while visible. Selecting a quote opens a price question in Vision. Market cards refresh every five minutes. Price ribbons and hourly volume columns use a fixed depth in 3D mode. Switch to **Flat** to view the same underlying observations.

In **Live markets**, choose a coin and switch between 24 hours and 7 days. The line connects price samples by time. Move over it, tap it, or focus the slider and press the arrow keys to read an observed USD price and its UTC time. **Ask Vision about this point** explains that observation using the same snapshot. Expand **Chart source** to inspect the request. Solana pool cards compare trailing 24-hour volumes within the displayed group. Their busiest-hour answers include an interactive bar chart of the completed hours. [CoinGecko historical prices](https://docs.coingecko.com/reference/coins-id-market-chart)

## Market coverage

The selected coin’s price chart has a collapsed **Related headlines** list with up to five publisher headlines from the most recent 10 English-language news results for that exact CoinGecko asset ID. Stories must fall within the selected 24-hour or seven-day window. Select **Locate on chart** to inspect the last observed price at or before publication and the next sample. Chart markers use the publication timestamp. A one-day chart accepts a gap up to 15 minutes between the surrounding samples, and a seven-day chart accepts up to three hours. Wider gaps leave the headline unpaired. News and chart times are UTC.

Ask Vision **“News for BTC”** or use **Related headlines** on a coin answer. The Solana pools view includes network-level Solana reporting. The feed refreshes with the market view every five minutes while visible, and direct chat lookups request fresh coverage. Publisher links open the original articles. [CoinGecko news endpoint](https://docs.coingecko.com/reference/news)

## Automatic story tracking

While the local server runs, Vision checks news every five minutes for the first three assets in each market list, then further list members if needed and for Solana network news on the pools card. It follows up to three recent publisher URLs per market, ordered by publication time, and keeps previously seen articles eligible for seven days. Newer stories can displace older ones. A quiet category can show fewer than three. For these cards the article must have the matching CoinGecko tag and name the tracked asset or ticker in its headline. Each publisher link identifies a separate article. A headline edit on the same link is timestamped when observed.

Every minute the server batches the watched asset IDs into a CoinGecko USD quote request, including rolling 24-hour trading volume, market capitalization and provider observation times. The headline selects an aggregate metric where supported, including distance from the dollar peg for recognized USD stablecoins. Other stories show the tagged asset’s price as market context. These figures do not confirm a vote, launch, transaction or cause of a move. For price and peg stories, Vision also looks up the last sampled USD price at or before that article’s publication. It compares subsequent asset prices with that fixed, dated observation. Expand an observation to compare against the first fresh sample collected after publication. Missing, stale or out-of-order quotes leave the dated prior sample visible. Monitoring continues with the browser closed while the server is running. Atomic local snapshots in ignored `out/story-watch-v1.json` preserve the baseline across restarts. [CoinGecko news](https://docs.coingecko.com/reference/news) · [CoinGecko quotes](https://docs.coingecko.com/reference/simple-price)

## Check a story’s volume claim

The home page publishes Vision’s own latest finding about USD trading volume across two sampled SOL/USDC pools. Choose **Check this claim** to open the dated edition. In News, on a tracked external SOL or USDC story, **Explore trading around this story** opens a follow-up about the same period. A lending-rate headline, for example, calls for different evidence to verify the publisher’s claim.

Vision selects up to two pools that contain **both exact mints**, ranked by reported USD reserves on page one of CoinGecko’s wrapped SOL pool listing. The pool page and both token addresses in each chart are checked. Discovery and chart responses can list the pair in different orders. As soon as two pools are selected, later checks pin that selection. Each pool needs three complete hourly USD volumes before publication and three after, skipping the hour straddling publication. A returned zero is valid. Missing or duplicate hours, a different pair or a missing second pool withhold the combined conclusion. Share of gains counts only positive changes in its denominator. The finding covers the sampled pools and windows. [CoinGecko pool candles](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)

While the local server runs, its minute scheduler follows eligible stories even after they rotate off the cards. It handles up to two due checks per tick. It retries sparse coverage or a provider failure after 15 minutes and rechecks completed observations every six hours during the seven-day monitoring period. Opening a card reads the saved result. The desk writes numbered editions atomically to the ignored local `out/claim-history-v2/` directory. A new measured result gets a new edition. A temporary API failure keeps the prior finding available. Edition links work on the machine hosting the desk, including after a restart. Download the files below to share elsewhere.

Save **vision-claim.html** to share the dated, standalone reading view, and **vision-evidence.json** to share the original pool-selection response, candle responses, source paths, fetch times, formula version and result. With the checkout and Node installed, run the following offline from the repo root.

```sh
node src/replay-claim.mjs ~/Downloads/vision-evidence.json
```

Exit code 0 means the saved inputs reproduce the saved result. An independently authenticated source would be required to establish that those inputs came from CoinGecko. The label for a completed check is **Reproducible from CoinGecko data**.

### Read the Market pulse chart

Open **Check this claim** on a published volume finding. Its Market pulse uses the frozen edition’s hourly candles. Points show the USD close at the end of each interval for one identified pool; shading spans that hour’s reported low and high. Price marks require an unambiguous SOL orientation, a valid price range and positive volume. Stacked segments show reported USD turnover by pool. A triangle marks the article’s publication time. Rings identify the highest combined volume among the included hours, including ties. The publication hour is omitted when it straddles the window boundary.

Hover, focus or select a mark to inspect its dated source. Each evidence row links to that part of the numbered local edition. Exported HTML preserves the chart and the source rows for offline reading. Rechecks issue a new edition if plotted prices or measured volumes change. These candles support observations about trading; executable order-book depth, trader identity, motive and cryptographic attestation require separate evidence. [CoinGecko pool OHLCV specification](https://docs.coingecko.com/reference/pool-ohlcv-contract-address)

### Inspect the swaps behind an hour

Open a saved Market pulse edition, select a volume bar or the busiest-hour ring, and choose **Inspect this hour** for a named pool. Vision fetches the CoinGecko pool trades for that edition’s UTC hour using inclusive bounds from the start second through the final second. It requests up to 300 records per page, follows the cursor to its explicit end and includes provider-flagged anomalous trades. Each distinct trade ID counts once. Multiple swaps can share one Solana transaction signature.

The inspection ranks swaps by reported USD value, totals their unrounded valuations, compares the sum with the edition’s saved candle and shows the share of the largest ten swaps (or all swaps if fewer than ten). A failed page, missing cursor metadata, malformed trade or conflicting duplicate yields partial coverage and withholds the total and percentage. Complete inspections are cached in the ignored local `out/trade-hours/` directory. The JSON download contains the source request, collection times, observed trade IDs, amounts and signatures. [CoinGecko historical pool trades](https://docs.coingecko.com/reference/pool-trades-contract-address-range)

Each swap links to Solana Explorer. **Check finality on Solana** sends only the selected public signature in a read-only mainnet `getTransaction` request at finalized commitment. The check reports success or failure, agreement with the provider’s slot, a reference to the pool in instruction accounts when visible, and the two mints in transaction-wide token balance records. A routed transaction may contain other swaps. CoinGecko supplies the USD value. Public RPC may be rate limited or lack archival coverage. [Solana getTransaction](https://solana.com/developers/docs/rpc/http/gettransaction)

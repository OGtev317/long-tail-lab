# Pool Brief · Long Tail Lab

Pool Brief is a research tool for people writing about Solana markets. It answers a question a writer can check before publishing a headline: did the same token move by a similar amount in two pools? Enter a mint to generate a shareable HTML brief and a JSON record of the observations behind each figure.

Built for the **Analytics, Data & Media** track of the December 2026 CoinGecko Long Tail hackathon. The offline example is runnable now. Live provider verification is pending.

## Run the offline example

Use Node.js 22.9 or later. Run `npm test`, then `npm run demo`. Open the printed `out/demo-…/index.html` in a browser. No installation, account, server or key is needed. Open **Inspect source and observations** to reproduce either pool's move. The local fixture contains invented addresses, venues and prices with a known 27-percentage-point difference. Its results are labeled synthetic.

## How CoinGecko API is used

For a live run, create a local `.env` from `.env.example` if needed and set `COINGECKO_API_KEY` there using your project’s Pro/Analyst key. Only the live command contacts CoinGecko. Run `npm run live -- <SOLANA_MINT_ADDRESS>`. It calls the fixed CoinGecko Pro API host from Node. Each successful two-pool run uses three GET requests. The static HTML and JSON contain public observations and source paths. Rates, errors or missing credentials never cause substitution of demo figures. Reports are unique snapshots under the ignored `out/` directory.

The first page of [top pools by token](https://docs.coingecko.com/reference/top-pools-contract-address) supplies pool addresses, base/quote relationships and reported reserves. The tool selects up to two pools with the highest positive reserves among those returned. It fetches [hourly candles](https://docs.coingecko.com/reference/pool-ohlcv-contract-address) for the selected mint in USD. It checks the token address in each chart's metadata. The public live report credits CoinGecko API.

## How Solana is used

All provider calls use the `solana` network. Selection uses the token's 32-byte mint address, including when it is the quote side of a pool. Each evidence record carries the mint and pool addresses. All market observations come through CoinGecko. The app uses no wallet, funds, signatures or direct RPC.

## Reading a result

Both pools must have all six consecutive completed hourly candles with positive trading volume. The interval is fixed in UTC before fetching. For each pool, percent move = 100 × (last close ÷ first open − 1). The reported gap is the absolute difference between the two moves in percentage points. A single pool, invalid series or missing interval yields no comparison. Reported reserves describe the provider snapshot at inquiry time. They do not measure historical reserves, expected slippage or executable depth. Two pools can belong to the same venue. A price move confined to these observations cannot establish a market-wide move or its cause.

## What was built during the window

Started December 2, 2026 in a fresh repository. The reader, fixture, calculation checks, CLI and static renderer were written here. The entry uses CoinGecko’s Solana onchain data to produce a sourced comparison a writer can inspect before sharing.

Before submission: verify real responses for multiple mints, choose a real case with adequate coverage, record an independently checked result, provide a working demo, two to four screenshots or GIFs and a video of at most three minutes. [Event and track listings](https://superteam.fun/earn/hackathon/long-tail)

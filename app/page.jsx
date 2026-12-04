import {DeskScript,Wordmark} from './desk-ui';

export const metadata = {title:'SnarkBytes · Solana Market Desk'};

export default function MarketDeskPage() {
  return (
    <div className="market-home">
      <main>
        <header>
          <Wordmark />
          <nav className="primary-nav" aria-label="Primary navigation">
            <a href="#desk">News desk</a>
            <a href="#volume-finding">Latest brief</a>
            <a href="#markets">Markets</a>
          </nav>
        </header>

        <div className="quote-feed" aria-label="Latest coin prices">
          <div className="quote-title">
            <button id="top-coins">Solana ecosystem</button>
            <small id="quote-time">Loading prices…</small>
            <button id="ticker-pause" type="button" aria-pressed="false">Pause ticker</button>
          </div>
          <div id="quotes" />
        </div>

        <section id="desk" className="terminal" aria-labelledby="desk-title">
          <div className="term-bar">
            <h1 id="desk-title">Solana market stories</h1>
            <p>Pick a headline to see the market around it, what the data supports and the largest trades on Solana.</p>
          </div>
          <section id="news-view" className="term-news" aria-labelledby="news-heading">
            <div className="wire-top">
              <h2 id="news-heading">Live Solana ecosystem news</h2>
              <label>Market <select id="news-category"><option value="all">All coverage</option></select></label>
            </div>
            <p id="wire-status" role="status">Connecting to CoinGecko…</p>
            <button id="wire-new" hidden />
            <div id="news-body" aria-label="Headlines" />
            <button id="wire-more" hidden>Show older stories</button>
          </section>
          <div className="term-main">
            <section className="term-chart" aria-labelledby="story-pair">
              <div className="story-head">
                <h2 id="story-pair">Market around the story</h2>
                <small id="story-source" />
              </div>
              <div id="story-chart" aria-live="polite"><p>Select a headline to see its market.</p></div>
            </section>
            <section className="term-tape" aria-labelledby="tape-title">
              <h2 id="tape-title">Evidence tape · largest Solana trades</h2>
              <div id="story-tape"><p>Trades appear for SOL stories.</p></div>
            </section>
          </div>
          <aside className="term-facts" aria-label="Selected story">
            <div id="story-facts"><p>Select a headline to check it.</p></div>
          </aside>
        </section>

        <section id="volume-finding" aria-labelledby="finding-title">
          <h2 id="finding-title">Latest market brief</h2>
          <div id="finding-body" aria-live="polite"><p>Looking for a completed comparison…</p></div>
        </section>
        <section id="markets" aria-labelledby="market-title">
          <div className="section-title">
            <h2 id="market-title">Solana markets</h2>
            <button id="refresh">Refresh</button>
          </div>
          <div id="data-view">
            <div className="market-hero">
              <article className="sol-overview">
                <div className="overview-heading">
                  <div>
                    <small>SOL / USD · GLOBAL PRICE</small>
                    <p id="sol-price">—</p>
                    <p id="sol-change">Loading price…</p>
                  </div>
                  <div className="sol-period" role="group" aria-label="SOL price timeframe">
                    <button data-sol-days="1">24 hours</button>
                    <button data-sol-days="7" aria-pressed="true">7 days</button>
                  </div>
                </div>
                <div id="sol-chart" aria-live="polite">Loading price history…</div>
              </article>
              <aside className="market-side">
                <h3>Solana ecosystem</h3>
                <p>Global market data for assets in CoinGecko’s Solana ecosystem category.</p>
                <div id="market-cards" aria-label="Market snapshots" />
              </aside>
            </div>
            <h3 className="market-overview-title">Solana ecosystem assets</h3>
            <div id="market-detail">
              <h3 id="detail-title">Solana ecosystem</h3>
              <p id="status" role="status" />
              <div id="feed" />
            </div>
          </div>
        </section>
        <section id="follow-ups" aria-labelledby="follow-title">
          <div className="follow-title"><h2 id="follow-title">Scheduled story checks</h2></div>
          <p id="promise-strip" className="promise-strip" role="status" hidden />
          <div id="follow-cards"><p>Loading followed stories…</p></div>
        </section>

        <section className="chat" aria-labelledby="chat-title">
          <div className="identity"><span className="lens" aria-hidden="true" /><h2 id="chat-title">Ask SnarkBytes</h2></div>
          <p className="intro">What would you like to know about crypto today?</p>
          <div id="thread" role="log" aria-label="Conversation with SnarkBytes" aria-live="polite" tabIndex={0} />
          <form>
            <label className="sr" htmlFor="question">Message SnarkBytes</label>
            <div className="composer">
              <input id="question" required maxLength={220} autoComplete="off" placeholder="Ask about a coin, market, or Solana pool…" />
              <button id="send">Send</button>
            </div>
          </form>
          <div className="examples" aria-label="Suggested questions">
            <button>What’s moving?</button>
            <button>What is the price of SOL?</button>
            <button>Show Solana pools</button>
          </div>
        </section>
        <footer>
          <span>
            <a href="https://www.coingecko.com/en/api">Data provided by CoinGecko</a>
            {' · '}
            <a href="https://www.geckoterminal.com">On-chain data provided by GeckoTerminal</a>
          </span>
          <span>Market cards update every 5 minutes while visible</span>
        </footer>
      </main>
      <DeskScript src="/desk.js" />
    </div>
  );
}

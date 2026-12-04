import {DeskScript} from '../desk-ui';

export const metadata = {title:'Inspect this hour · SnarkBytes'};

export default function HourPage() {
  return (
    <main className="claim-page">
      <header>
        <b>SnarkBytes</b>
        <a href="/" id="back">Market desk</a>
      </header>
      <article>
        <h1>Inspect this hour</h1>
        <p id="hour-status" role="status">Retrieving CoinGecko trade pages…</p>
        <div id="trades" />
      </article>
      <DeskScript src="/hour.js" />
    </main>
  );
}

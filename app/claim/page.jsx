import {DeskScript,Wordmark} from '../desk-ui';

export const metadata = {title:'Market brief · SnarkBytes'};

export default function ClaimPage() {
  return (
    <div className="follow-page">
      <main className="claim-page">
        <header>
          <Wordmark />
          <a href="/">All follow-ups</a>
        </header>
        <article>
          <h1>Solana market brief</h1>
          <p id="claim-status" role="status">Loading market evidence…</p>
          <div id="claim-report" />
        </article>
      </main>
      <DeskScript src="/claim.js" />
    </div>
  );
}

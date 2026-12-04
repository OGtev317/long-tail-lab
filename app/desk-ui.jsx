import {headers} from 'next/headers';
import Script from 'next/script';

export async function DeskScript({src}) {
  const nonce = (await headers()).get('x-nonce');
  return <Script src={src} type="module" nonce={nonce} strategy="afterInteractive" />;
}

export function Wordmark() {
  return (
    <a className="wordmark" href="/">
      <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        <circle cx="16" cy="16" r="5" fill="#112139" />
        <path d="M16 4.5A11.5 11.5 0 1 0 24.13 7.87" fill="none" stroke="#e0480f" strokeWidth="3" strokeLinecap="round" />
        <path d="M22.8 11.08 22.36 6.1 27.34 6.54" fill="none" stroke="#e0480f" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span>SnarkBytes</span>
    </a>
  );
}

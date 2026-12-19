import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const indexPath = join(process.cwd(), 'dist', 'index.html');

if (!existsSync(indexPath)) {
  console.error('inject-web-head: dist/index.html is missing; run expo export first');
  process.exit(1);
}

let html = readFileSync(indexPath, 'utf8');

if (html.includes('data-laila-head')) {
  console.log('inject-web-head: head already present');
  process.exit(0);
}

if (!html.includes('</head>')) {
  console.error('inject-web-head: dist/index.html has no closing head tag');
  process.exit(1);
}

const csp = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: http: https:",
  "media-src 'self' blob: http: https:",
  "connect-src 'self' data: blob: http: https: ws: wss:",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join('; ');

const head = `
    <meta data-laila-head http-equiv="Content-Security-Policy" content="${csp}" />
    <meta name="color-scheme" content="dark light" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <link rel="manifest" href="/manifest.json" />
    <link rel="apple-touch-icon" href="/icon.png" />
    <style id="laila-base">
      html, body { background: #0B0B0D; }
      body { overscroll-behavior: none; }
      ::selection { background: rgba(250,45,72,0.35); color: #fff; }
      * { -webkit-tap-highlight-color: transparent; }
      input, button, textarea { font-family: inherit; }
      :focus-visible { outline: 2px solid rgba(250,45,72,0.9); outline-offset: 3px; }
      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after {
          animation-duration: 0.001ms !important;
          transition-duration: 0.001ms !important;
        }
      }
    </style>`;

html = html.replace('</head>', `${head}\n  </head>`);
writeFileSync(indexPath, html, 'utf8');
console.log('inject-web-head: CSP and installable head tags added to dist/index.html');

import fs from 'node:fs';
import path from 'node:path';
import { Router, type Request } from 'express';
import { eq } from 'drizzle-orm';
import QRCode from 'qrcode';
import sharp from 'sharp';
import { db } from './db/client';
import { groups } from './db/schema';
import { normalizeInviteCode } from './groups/invite';

/**
 * Link previews for invite links (WhatsApp, iMessage, Slack… read Open Graph tags).
 * /join/CODE gets the app page with og: tags; the image shows the group's QR code + name.
 * Only the group name is shown — never players (doc 04). Unknown codes get a generic card.
 */
const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

async function groupFor(raw: string) {
  const code = normalizeInviteCode(raw);
  if (!code) return null;
  const [g] = await db
    .select({ name: groups.name, code: groups.inviteCode })
    .from(groups)
    .where(eq(groups.inviteCode, code));
  return g ?? null;
}

function origin(req: Request) {
  const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol).split(',')[0];
  return `${proto}://${req.get('host')}`;
}

/** Fit long group names onto the card. */
function fitName(name: string): { lines: string[]; size: number } {
  if (name.length <= 16) return { lines: [name], size: 64 };
  if (name.length <= 24) return { lines: [name], size: 48 };
  const words = name.split(' ');
  const lines = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if ((cur + ' ' + w).trim().length > 20 && cur) lines.push(w);
    else lines[lines.length - 1] = (cur + ' ' + w).trim();
  }
  return { lines: lines.slice(0, 2), size: 44 };
}

export async function inviteCardPng(
  link: string,
  name: string | null,
  code: string | null,
): Promise<Buffer> {
  const W = 1200;
  const H = 630;
  const qrSvg = await QRCode.toString(link, {
    type: 'svg',
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#0e2a20', light: '#ffffff' },
  });
  const qrInner = qrSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const viewBox = /viewBox="([^"]+)"/.exec(qrSvg)?.[1] ?? '0 0 33 33';
  const { lines, size } = fitName(name ?? 'a ShuffleTally group');
  const nameText = lines
    .map(
      (l, i) =>
        `<text x="560" y="${300 + i * (size + 8)}" font-size="${size}" font-weight="700" fill="#F4F1E8">${esc(l)}</text>`,
    )
    .join('');
  const below = 300 + (lines.length - 1) * (size + 8);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><radialGradient id="g" cx="30%" cy="40%" r="80%"><stop offset="0" stop-color="#1c4a37"/><stop offset="1" stop-color="#0e2a20"/></radialGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#g)"/>
  <rect x="24" y="24" width="${W - 48}" height="${H - 48}" rx="28" fill="none" stroke="#F2C14E" stroke-opacity=".55" stroke-width="2"/>
  <rect x="80" y="95" width="440" height="440" rx="28" fill="#ffffff"/>
  <svg x="100" y="115" width="400" height="400" viewBox="${viewBox}">${qrInner}</svg>
  <g font-family="DejaVu Sans, Arial, Helvetica, sans-serif">
    <text x="560" y="150" font-size="30" font-weight="700" fill="#F2C14E" letter-spacing="3">YOU'RE INVITED TO</text>
    ${nameText}
    <text x="560" y="${below + 70}" font-size="30" fill="#B9C7BE">Tap the link or scan to join</text>
    ${code ? `<text x="560" y="${below + 130}" font-size="40" font-weight="700" fill="#F2C14E" letter-spacing="4">${esc(code)}</text>` : ''}
    <text x="560" y="540" font-size="34" font-weight="700" fill="#F4F1E8">Shuffle<tspan fill="#F2C14E">Tally</tspan></text>
    <text x="560" y="575" font-size="22" fill="#B9C7BE">Card night scorebook · no real money</text>
  </g>
</svg>`;
  return sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
}

export function invitePreviewRouter(staticDir: string | undefined) {
  const r = Router();
  const cache = new Map<string, { at: number; png: Buffer }>();

  r.get('/api/og/invite/:code.png', async (req, res, next) => {
    try {
      const g = await groupFor(String(req.params.code));
      const link = `${origin(req)}/join/${g?.code ?? ''}`;
      const key = `${g?.code ?? '-'}|${g?.name ?? ''}|${link}`;
      let hit = cache.get(key);
      if (!hit || Date.now() - hit.at > 3600_000) {
        hit = { at: Date.now(), png: await inviteCardPng(link, g?.name ?? null, g?.code ?? null) };
        cache.set(key, hit);
        if (cache.size > 500) cache.delete(cache.keys().next().value!);
      }
      res
        .set('Content-Type', 'image/png')
        .set('Cache-Control', 'public, max-age=3600')
        .send(hit.png);
    } catch (err) {
      next(err);
    }
  });

  if (staticDir) {
    const template = () => fs.readFileSync(path.join(staticDir, 'index.html'), 'utf8');
    r.get('/join/:code', async (req, res, next) => {
      try {
        const g = await groupFor(String(req.params.code));
        const base = origin(req);
        const title = g ? `Join ${g.name} on ShuffleTally` : 'Join a group on ShuffleTally';
        const desc =
          'Card night scorebook — tap to join the group and keep score together. No real money.';
        const img = `${base}/api/og/invite/${encodeURIComponent(g?.code ?? 'none')}.png`;
        const url = `${base}/join/${encodeURIComponent(g?.code ?? String(req.params.code))}`;
        const tags = [
          `<meta property="og:type" content="website" />`,
          `<meta property="og:site_name" content="ShuffleTally" />`,
          `<meta property="og:title" content="${esc(title)}" />`,
          `<meta property="og:description" content="${esc(desc)}" />`,
          `<meta property="og:url" content="${esc(url)}" />`,
          `<meta property="og:image" content="${esc(img)}" />`,
          `<meta property="og:image:width" content="1200" />`,
          `<meta property="og:image:height" content="630" />`,
          `<meta property="og:image:alt" content="${esc(title)} — QR code to join" />`,
          `<meta name="twitter:card" content="summary_large_image" />`,
        ].join('\n    ');
        const html = template()
          .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
          .replace('</head>', `    ${tags}\n  </head>`);
        res.set('Cache-Control', 'no-cache').type('html').send(html);
      } catch (err) {
        next(err);
      }
    });
  }
  return r;
}

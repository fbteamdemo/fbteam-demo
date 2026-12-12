/* F&B Operation Team Suite - jembatan Cloudflare Pages -> Apps Script (pengganti api.php / Netlify Function)
 * Browser  ->  POST /api.php  ->  Pages Function ini  ->  Apps Script Web App (doPost)  ->  Google Sheets / Drive
 * Variables (Cloudflare: Workers & Pages > proyek > Settings > Variables and Secrets):
 *   PROXY_KEY = kunci dari setupHosting() di Apps Script (Logs)   [jenis: Secret]
 *   GAS_URL   = alamat Web app Apps Script (berakhiran /exec)
 * Kunci TIDAK pernah dikirim ke browser. Hanya fungsi berawalan "api" yang diteruskan.
 */
const MAX_BODY = 20000000;     // 20 MB (Cloudflare mengizinkan jauh lebih besar; Apps Script sendiri membatasi ~50 MB)
const GAS_TIMEOUT_MS = 120000; // Apps Script dibatasi 6 menit; 2 menit cukup untuk laporan besar

const json = (o, status = 200) => new Response(JSON.stringify(o), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export async function onRequest(context) {
  const req = context.request;
  if (req.method !== 'POST') return json({ ok: 0, e: 'Method not allowed' }, 405);

  // hanya halaman dari domain ini yang boleh memanggil (bila browser mengirim Origin)
  const origin = req.headers.get('origin');
  if (origin) {
    let oh = '';
    try { oh = new URL(origin).host; } catch (_) {}
    if (oh !== new URL(req.url).host) return json({ ok: 0, e: 'FORBIDDEN_ORIGIN' }, 403);
  }

  const KEY = String((context.env && context.env.PROXY_KEY) || '');
  const GAS = String((context.env && context.env.GAS_URL) || '');
  if (KEY.length < 32 || !/^https:\/\/script\.google\.com\/(macros|a\/)/.test(GAS)) {
    return json({ ok: 0, e: 'Hosting belum dikonfigurasi: isi PROXY_KEY dan GAS_URL di Cloudflare (Settings > Variables and Secrets), lalu deploy ulang. / Hosting not configured: set PROXY_KEY and GAS_URL in Cloudflare (Settings > Variables and Secrets), then redeploy.' }, 500);
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ ok: 0, e: 'Data terlalu besar / Request too large.' }, 413);

  let body;
  try { body = JSON.parse(raw); } catch (_) { return json({ ok: 0, e: 'Bad request' }, 400); }
  const fn = body && typeof body.fn === 'string' ? body.fn : '';
  if (!/^api[A-Za-z0-9]+$/.test(fn)) return json({ ok: 0, e: 'FORBIDDEN_FN' }, 403);
  const a = Array.isArray(body.a) ? body.a : [];

  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), GAS_TIMEOUT_MS);
  try {
    const res = await fetch(GAS, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ k: KEY, fn, a }),
      redirect: 'follow',          // Apps Script membalas 302 ke script.googleusercontent.com
      signal: ctl.signal,
    });
    const txt = await res.text();
    let j;
    try { j = JSON.parse(txt); } catch (_) { j = null; }
    if (!j || typeof j !== 'object') {
      return json({ ok: 0, e: 'Apps Script mengembalikan respons tak valid (HTTP ' + res.status + '). Pastikan Web app: Execute as = Me, Who has access = Anyone, dan GAS_URL benar. / Invalid Apps Script response (HTTP ' + res.status + ').' }, 502);
    }
    return new Response(txt, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
  } catch (err) {
    const timeout = err && err.name === 'AbortError';
    return json({ ok: 0, e: timeout ? 'Waktu habis / Timed out. Coba lagi atau persempit periode data.' : 'Gagal menghubungi Apps Script / Could not reach Apps Script: ' + String((err && err.message) || err) }, 504);
  } finally {
    clearTimeout(tm);
  }
}

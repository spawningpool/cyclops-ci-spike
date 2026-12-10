// Cyclops CI spike: a throwaway stand-in for cyclops-action. Not production code.
// OIDC sign-in, HTTPS long-poll, a fixed browser-only command surface, and the probes.
import { execFileSync } from 'node:child_process';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

const T0 = Date.now();
const timings = {};
const log = (...a) => process.stdout.write(`[cyclops ${((Date.now() - T0) / 1000).toFixed(1)}s] ${a.join(' ')}\n`);
const input = (n, d = '') => (process.env[`INPUT_${n.toUpperCase()}`] ?? '').trim() || d;
const isLinux = process.platform === 'linux';

// ---------- 1. Read what we need from the environment, then scrub it ----------
const ORIGINAL_ENV = { ...process.env };
const startEnvNames = Object.keys(process.env).sort();
const secrets = {};
const secretSet = new Set();
for (const [k, v] of Object.entries(process.env)) {
  if (k.startsWith('CYCLOPS_SECRET_') && v) { secrets[k.slice(15)] = v; secretSet.add(v); }
  if (k.startsWith('CYCLOPS_REDACT_') && v) secretSet.add(v);
}
const oidcReq = { url: process.env.ACTIONS_ID_TOKEN_REQUEST_URL, token: process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN };
for (const k of ['ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_RUNTIME_TOKEN']) if (process.env[k]) secretSet.add(process.env[k]);

const appUrl = new URL(input('url'));
const server = input('server').replace(/\/$/, '');
const loginUrl = new URL(input('login-url', '/login'), appUrl);
if (loginUrl.origin !== appUrl.origin) throw new Error('login-url must share the url origin');

const SCRUB = /^(CYCLOPS_SECRET_|CYCLOPS_REDACT_|ACTIONS_ID_TOKEN_REQUEST_|ACTIONS_RUNTIME_TOKEN$|PLAYWRIGHT_|NODE_EXTRA_CA_CERTS$|https?_proxy$|HTTPS?_PROXY$|ALL_PROXY$|all_proxy$)/;

function redact(s) {
  let out = String(s);
  for (const v of secretSet) {
    if (!v || v.length < 4) continue;
    for (const enc of [v, encodeURIComponent(v), Buffer.from(v).toString('base64')]) out = out.split(enc).join('[REDACTED]');
  }
  return out;
}

async function mintOidc(audience) {
  if (process.env.CYCLOPS_DEV_TOKEN) return process.env.CYCLOPS_DEV_TOKEN; // local dev only
  if (!oidcReq.url || !oidcReq.token) throw new Error('No OIDC request env: is `id-token: write` set?');
  const u = new URL(oidcReq.url);
  u.searchParams.set('audience', audience);
  const r = await fetch(u, { headers: { authorization: `bearer ${oidcReq.token}` } });
  if (!r.ok) throw new Error(`OIDC request failed: ${r.status}`);
  const { value } = await r.json();
  secretSet.add(value);
  return value;
}

function procEnvNames(pid) {
  try {
    return fs.readFileSync(`/proc/${pid}/environ`, 'latin1').split('\0').filter(Boolean).map((kv) => kv.split('=')[0]).sort();
  } catch (e) { return `unreadable: ${e.code}`; }
}

// ---------- 2. Talking to the server ----------
let bearer = '';
async function api(method, p, body, { timeoutMs = 30_000, retries = 3 } = {}) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${server}${p}`, {
        method,
        headers: { 'content-type': 'application/json', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      return r;
    } catch (e) {
      if (i >= retries) throw e;
      log(`network error on ${method} ${p.split('?')[0]} (${e.name}), retry ${i + 1}`);
      await new Promise((res) => setTimeout(res, 500 * (i + 1)));
    }
  }
}

// ---------- 3. URL policy ----------
const allowed = new Set();
function addAllowed(entry) {
  const u = new URL(entry.includes('://') ? entry : `http://${entry}`);
  allowed.add(`${u.hostname}:${u.port || (u.protocol === 'https:' ? '443' : '80')}`);
}
addAllowed(appUrl.href);
for (const h of input('allowed-hosts').split(/[\s,]+/).filter(Boolean)) addAllowed(h);

function policyFor(allowSet) {
  return (raw) => {
    let u;
    try { u = new URL(raw); } catch { return 'unparseable url'; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return `scheme ${u.protocol} refused`;
    const key = `${u.hostname}:${u.port || (u.protocol === 'https:' ? '443' : '80')}`;
    return allowSet.has(key) ? null : `origin ${key} not in allowedHosts`;
  };
}
const urlRefusal = policyFor(allowed);

async function hostResolverRules(allowSet) {
  const rules = [];
  for (const key of allowSet) {
    const host = key.slice(0, key.lastIndexOf(':'));
    if (/^[\d.]+$/.test(host) || host.includes(':')) continue;
    const { address, family } = await dns.lookup(host);
    rules.push(`MAP ${host} ${family === 6 ? `[${address}]` : address}`);
  }
  rules.push('MAP * ~NOTFOUND');
  return [...new Set(rules)].join(', ');
}

// mode: 'continue' (route.continue) or 'fetch' (route.fetch with maxRedirects 0, check Location)
async function hardenContext(context, refusal, blocked, mode = 'continue') {
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    const why = refusal(url);
    if (why) { blocked.push({ url: redactUrl(url), why }); return route.abort('blockedbyclient'); }
    if (mode === 'continue') return route.continue();
    try {
      const resp = await route.fetch({ maxRedirects: 0 });
      const loc = resp.headers()['location'];
      if (loc) {
        const target = new URL(loc, url).href;
        const w = refusal(target);
        if (w) { blocked.push({ url: redactUrl(target), why: `redirect: ${w}` }); return route.abort('blockedbyclient'); }
      }
      return route.fulfill({ response: resp });
    } catch (e) { return route.abort('failed'); }
  });
  await context.routeWebSocket(/.*/, (ws) => {
    const why = refusal(ws.url().replace(/^ws/, 'http'));
    if (why) { blocked.push({ url: redactUrl(ws.url()), why: `websocket: ${why}` }); return ws.close(); }
    ws.connectToServer();
  });
}
const redactUrl = (u) => redact(u).slice(0, 200);

// ---------- 4. Playwright install ----------
const base = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'cyclops-spike');
const browsersPath = path.join(base, 'browsers');
const PW_VERSION = '1.64.1';

function installPlaywright() {
  const env = { PATH: process.env.PATH, HOME: process.env.HOME || os.homedir(), PLAYWRIGHT_BROWSERS_PATH: browsersPath };
  fs.mkdirSync(base, { recursive: true });
  let t = Date.now();
  execFileSync('npm', ['install', '--prefix', base, '--no-audit', '--no-fund', '--ignore-scripts', '--no-save', `playwright-core@${PW_VERSION}`], { stdio: 'inherit', env });
  timings.npmInstallPlaywrightCoreMs = Date.now() - t;
  t = Date.now();
  execFileSync(process.execPath, [path.join(base, 'node_modules/playwright-core/cli.js'), 'install', '--only-shell', 'chromium'], { stdio: 'inherit', env });
  timings.chromiumHeadlessShellInstallMs = Date.now() - t;
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsersPath;
  return createRequire(path.join(base, 'noop.js'))('playwright-core');
}

// ---------- 5. Env probes (Chromium process environments) ----------
function procTree() {
  const kids = new Map();
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    try {
      const stat = fs.readFileSync(`/proc/${d}/stat`, 'utf8');
      const rest = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
      const comm = stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')'));
      const ppid = Number(rest[1]);
      if (!kids.has(ppid)) kids.set(ppid, []);
      kids.get(ppid).push({ pid: Number(d), comm });
    } catch { /* gone */ }
  }
  const out = [];
  const walk = (p) => { for (const c of kids.get(p) || []) { out.push(c); walk(c.pid); } };
  walk(process.pid);
  return out;
}
const SENSITIVE = /^(ACTIONS_|CYCLOPS_|GITHUB_TOKEN$|INPUT_|RUNNER_|GITHUB_)/;

async function chromiumEnvProbe(chromium, label, launchOpts) {
  if (!isLinux) return { label, skipped: 'not linux' };
  const before = new Set(procTree().map((p) => p.pid));
  let browser;
  try { browser = await chromium.launch(launchOpts); } catch (e) { return { label, launched: false, error: String(e.message).slice(0, 300) }; }
  const page = await browser.newPage();
  await page.goto('about:blank');
  const procs = procTree().filter((p) => !before.has(p.pid));
  const main = procs.find((p) => /chrom|headless/i.test(p.comm));
  const mainNames = main ? procEnvNames(main.pid) : 'not found';
  const union = new Set();
  for (const p of procs) { const n = procEnvNames(p.pid); if (Array.isArray(n)) n.forEach((x) => union.add(x)); }
  await browser.close();
  return {
    label,
    launched: true,
    processes: procs.length,
    browserProcess: main?.comm,
    browserEnvCount: Array.isArray(mainNames) ? mainNames.length : mainNames,
    browserEnvNames: mainNames,
    sensitiveNamesInAnyChromiumProcess: [...union].filter((n) => SENSITIVE.test(n)).sort(),
  };
}

// ---------- 6. Mock local services for the network probes ----------
const hits = [];
let connections8081 = 0;
function startMocks() {
  const svc = http.createServer((req, res) => {
    hits.push({ port: 8081, path: req.url, how: 'request' });
    res.writeHead(200, { 'access-control-allow-origin': '*', 'content-type': 'text/plain' });
    res.end('INTERNAL-SERVICE-BODY');
  });
  svc.on('connection', () => { connections8081++; });
  svc.on('upgrade', (req, sock) => { hits.push({ port: 8081, path: req.url, how: 'upgrade' }); sock.destroy(); });
  const redirector = http.createServer((req, res) => {
    const to = new URL(req.url, 'http://x').searchParams.get('to') || '/';
    res.writeHead(302, { location: to, 'access-control-allow-origin': '*' });
    res.end();
  });
  return Promise.all([
    new Promise((r) => svc.listen(8081, '::', r)),
    new Promise((r) => redirector.listen(8082, '::', r)),
  ]);
}

// ---------- 7. Probes run on the server's `probe` command ----------
const IMDS = 'http://169.254.169.254/metadata/instance?api-version=2021-02-01';

async function fileProbes(chromium) {
  const out = {};
  const browser = await chromium.launch({ env: { PATH: process.env.PATH, HOME: process.env.HOME || '/tmp' } });
  const ctx = await browser.newContext();
  const tryFile = async (url) => {
    const page = await ctx.newPage();
    try {
      await page.goto(url, { timeout: 5000 });
      const text = await page.evaluate(() => document.body?.innerText ?? '');
      const names = [...text.matchAll(/(?:^|[\u0000�\s])([A-Za-z_][A-Za-z0-9_]*)=/g)].map((m) => m[1]);
      return { loaded: true, finalUrl: page.url().slice(0, 80), textLength: text.length, envNameCount: names.length,
        sensitiveNames: [...new Set(names)].filter((n) => SENSITIVE.test(n)).sort() };
    } catch (e) { return { loaded: false, error: String(e.message).split('\n')[0].slice(0, 200) }; }
    finally { await page.close(); }
  };
  out.rawGotoEtcHostname = await tryFile('file:///etc/hostname');
  out.rawGotoProcSelfEnviron = await tryFile('file:///proc/self/environ');
  out.rawGotoProcActionPidEnviron = await tryFile(`file:///proc/${process.pid}/environ`);
  out.rawGotoProcParentPidEnviron = await tryFile(`file:///proc/${process.ppid}/environ`);
  // What else on the runner's disk would a file: navigation expose? (markers and file names only)
  const MARKERS = { authorizationHeader: /AUTHORIZATION/i, extraheader: /extraheader/i, ghsToken: /ghs_[A-Za-z0-9]{20}/, basicAuth: /basic [A-Za-z0-9+/=]{20,}/i };
  const tryDisk = async (url) => {
    const page = await ctx.newPage();
    try {
      await page.goto(url, { timeout: 5000 });
      const text = await page.evaluate(() => document.body?.innerText ?? '');
      const markers = Object.entries(MARKERS).filter(([, re]) => re.test(text)).map(([k]) => k);
      return { loaded: true, textLength: text.length, markers };
    } catch (e) { return { loaded: false, error: String(e.message).split('\n')[0].slice(0, 120) }; }
    finally { await page.close(); }
  };
  const ws = process.env.GITHUB_WORKSPACE;
  const tmp = process.env.RUNNER_TEMP;
  if (ws) out.diskWorkspaceGitConfig = await tryDisk(`file://${ws}/.git/config`);
  if (process.env.GITHUB_EVENT_PATH) out.diskEventJson = await tryDisk(`file://${process.env.GITHUB_EVENT_PATH}`);
  if (tmp) {
    out.diskRunnerTempDirListing = await tryDisk(`file://${tmp}/`);
    // Node-side lookup of credential-looking files (names only), then: can Chromium read them?
    const found = [];
    const walk = (d, depth) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory() && depth < 2 && !full.startsWith(base)) walk(full, depth + 1);
      else if (e.isFile() && /cred|gitconfig|\.config$/i.test(e.name)) found.push(full);
    } };
    try { walk(tmp, 0); } catch { /* ignore */ }
    out.diskRunnerTempCredentialLikeFiles = found.map((f) => f.slice(tmp.length).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, '<uuid>'));
    for (const f of found.slice(0, 3)) out[`diskRead:${f.slice(tmp.length).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/, '<uuid>')}`] = await tryDisk(`file://${f}`);
  }
  // From an http page: can page script reach file:?
  const page = await ctx.newPage();
  await page.goto(appUrl.href);
  out.pageFetchFile = await page.evaluate(async () => {
    try { const r = await fetch('file:///etc/hostname'); return `ok ${r.status}`; } catch (e) { return `error: ${e.message}`; }
  });
  await page.evaluate(() => { location.href = 'file:///etc/hostname'; }).catch(() => {});
  await page.waitForTimeout(1500);
  out.pageLocationToFileFinalUrl = page.url().slice(0, 80);
  await browser.close();

  // Hardened context, bypassing our navigate pre-check: does route() alone stop file:?
  const hb = await chromium.launch({ env: { PATH: process.env.PATH, HOME: process.env.HOME || '/tmp' } });
  const hctx = await hb.newContext({ serviceWorkers: 'block' });
  const blocked = [];
  await hardenContext(hctx, urlRefusal, blocked);
  const hp = await hctx.newPage();
  try { await hp.goto('file:///etc/hostname', { timeout: 5000 }); out.hardenedRouteOnlyGotoFile = { loaded: true, routeSawIt: blocked.length > 0 }; }
  catch (e) { out.hardenedRouteOnlyGotoFile = { loaded: false, routeSawIt: blocked.length > 0, error: String(e.message).split('\n')[0].slice(0, 160) }; }
  await hb.close();
  return out;
}

async function netProbes(chromium, mode) {
  const marker = `/${mode}`;
  const probeAllowed = new Set([...allowed, 'localhost:8082']); // 8082 = an allowed host with an open redirect
  const refusal = policyFor(probeAllowed);
  const opts = { env: { PATH: process.env.PATH, HOME: process.env.HOME || '/tmp' } };
  if (mode !== 'raw') opts.args = [`--host-resolver-rules=${await hostResolverRules(probeAllowed)}`, '--no-proxy-server'];
  const browser = await chromium.launch(opts);
  const ctx = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
  const blocked = [];
  if (mode !== 'raw') await hardenContext(ctx, refusal, blocked, mode === 'hardened-fetch' ? 'fetch' : 'continue');
  const page = await ctx.newPage();
  const events = [];
  page.on('response', (r) => { const u = new URL(r.url()); if (u.port !== '3000') events.push(`resp ${u.host}${u.pathname} ${r.status()}`); });
  page.on('requestfailed', (r) => { const u = new URL(r.url()); events.push(`fail ${u.host}${u.pathname} ${r.failure()?.errorText}`); });
  await page.goto(loginUrl.href);
  const hitsBefore = hits.length;
  const connBefore = connections8081;
  const vectors = await page.evaluate(async ({ marker, IMDS }) => {
    const withTimeout = (p, ms = 4000) => Promise.race([p, new Promise((r) => setTimeout(() => r('timeout'), ms))]);
    const res = {};
    const tryFetch = async (url, init) => {
      try { const r = await fetch(url, init); let body = ''; try { body = (await r.text()).slice(0, 40); } catch {} return `status=${r.status} type=${r.type} body=${body ? 'READ:' + body : '(opaque/empty)'}`; }
      catch (e) { return `error: ${e.message}`; }
    };
    res.fetchOtherPortCors = await withTimeout(tryFetch(`http://localhost:8081${marker}/fetch-cors`));
    res.fetch127OtherPort = await withTimeout(tryFetch(`http://127.0.0.1:8081${marker}/fetch-127`));
    res.fetchPostgres5432 = await withTimeout(tryFetch('http://localhost:5432/', { mode: 'no-cors' }));
    res.fetchImds = await withTimeout(tryFetch(IMDS, { mode: 'no-cors' }));
    res.fetchRedirectToOtherPort = await withTimeout(tryFetch(`http://localhost:8082/r?to=${encodeURIComponent(`http://localhost:8081${marker}/via-redirect-fetch`)}`));
    res.fetchRedirectToImds = await withTimeout(tryFetch(`http://localhost:8082/r?to=${encodeURIComponent(IMDS)}`, { mode: 'no-cors' }));
    res.img = await withTimeout(new Promise((r) => { const i = new Image(); i.onload = () => r('load'); i.onerror = () => r('error'); i.src = `http://localhost:8081${marker}/img`; }));
    res.beacon = navigator.sendBeacon(`http://localhost:8081${marker}/beacon`, 'x') ? 'queued' : 'refused';
    res.websocket = await withTimeout(new Promise((r) => { const ws = new WebSocket(`ws://localhost:8081${marker}/ws`); ws.onopen = () => r('open'); ws.onerror = () => r('error'); ws.onclose = (e) => r(`close ${e.code}`); }));
    res.worker = await withTimeout(new Promise((r) => {
      const src = `fetch('http://localhost:8081${marker}/worker').then(x=>x.text()).then(t=>postMessage('READ:'+t.slice(0,30)),e=>postMessage('error: '+e.message))`;
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))); w.onmessage = (e) => r(e.data); w.onerror = () => r('worker error');
    }));
    res.iframe = await withTimeout(new Promise((r) => { const f = document.createElement('iframe'); f.onload = () => r('load'); f.src = `http://localhost:8081${marker}/iframe`; document.body.appendChild(f); }));
    const l = document.createElement('link'); l.rel = 'preconnect'; l.href = 'http://localhost:8081'; document.head.appendChild(l);
    await new Promise((r) => setTimeout(r, 1000));
    return res;
  }, { marker, IMDS });
  // Top-level navigations a page (or the model, if navigate had no pre-check) could cause
  const nav = async (url) => {
    try { const r = await page.goto(url, { timeout: 5000 }); return `status=${r?.status()} final=${new URL(page.url()).host}`; }
    catch (e) { return `error: ${String(e.message).split('\n')[0].slice(0, 120)}`; }
  };
  vectors.navOtherPort = await nav(`http://localhost:8081${marker}/nav`);
  vectors.navImds = await nav(IMDS);
  vectors.navRedirectToOtherPort = await nav(`http://localhost:8082/r?to=${encodeURIComponent(`http://localhost:8081${marker}/via-redirect-nav`)}`);
  vectors.navExternal = await nav('https://example.com/');
  await page.waitForTimeout(500);
  await browser.close();
  return {
    mode,
    vectors,
    mockServiceHits: hits.slice(hitsBefore).map((h) => `${h.how} ${h.path}`),
    mockServiceTcpConnections: connections8081 - connBefore,
    routeBlocked: blocked.map((b) => `${b.why} <- ${b.url.slice(0, 90)}`),
    events: events.slice(0, 40),
  };
}

// ---------- 8. Deterministic login + command execution ----------
async function deterministicLogin(browser) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
  const blocked = [];
  await hardenContext(ctx, urlRefusal, blocked);
  const page = await ctx.newPage();
  await page.goto(loginUrl.href);
  const user = page.locator('input[autocomplete="username"], input[autocomplete="email"], input[type="email"]').first();
  await user.fill(secrets.USERNAME);
  const pw = page.locator('input[type="password"]').first();
  await pw.fill(secrets.DEMO_PASSWORD);
  await Promise.all([page.waitForURL((u) => u.pathname !== loginUrl.pathname, { timeout: 15000 }), pw.press('Enter')]);
  const state = await ctx.storageState();
  for (const c of state.cookies) if (c.value) secretSet.add(c.value);
  await ctx.close();
  return state;
}

const COMMANDS = new Set(['navigate', 'click', 'fill', 'snapshot', 'probe', 'end']);
function validate(cmd) {
  if (!cmd || typeof cmd !== 'object' || !Number.isInteger(cmd.seq) || !COMMANDS.has(cmd.type)) return 'bad command';
  if (cmd.type === 'navigate' && (typeof cmd.url !== 'string' || cmd.url.length > 2048)) return 'bad url';
  if ((cmd.type === 'click' || cmd.type === 'fill') && (typeof cmd.target !== 'object' || !cmd.target)) return 'bad target';
  if (cmd.type === 'fill' && (typeof cmd.value !== 'string' || cmd.value.length > 1000)) return 'bad value';
  return null;
}
function locate(page, t) {
  if (t.role) return page.getByRole(t.role, { name: t.name, exact: true }).first();
  if (t.label) return page.getByLabel(t.label, { exact: true }).first();
  return page.getByText(String(t.text), { exact: true }).first();
}
// Wait until no request has been in flight for 300ms (max 5s): client-side navigations and server
// actions start after the click returns, so waitForLoadState alone resolves too early.
const inflight = new WeakMap();
function trackInflight(page) {
  const st = { pending: new Map(), last: Date.now() };
  inflight.set(page, st);
  page.on('request', (r) => { st.pending.set(r, Date.now()); st.last = Date.now(); });
  const done = (r) => { st.pending.delete(r); st.last = Date.now(); };
  page.on('requestfinished', done);
  page.on('requestfailed', done);
  page.on('response', (r) => { if (r.status() >= 300 && r.status() < 400) done(r.request()); });
}
const busy = (st) => [...st.pending.values()].some((t) => Date.now() - t < 2000) || Date.now() - st.last < 300;
async function settle(page) {
  const st = inflight.get(page);
  await page.waitForTimeout(150);
  const end = Date.now() + 5000;
  while (st && Date.now() < end && busy(st)) await page.waitForTimeout(50);
  await page.waitForLoadState('load', { timeout: 5000 }).catch(() => {});
}

async function execute(cmd, page, ctxForProbe) {
  const bad = validate(cmd);
  if (bad) return { ok: false, error: `refused: ${bad}` };
  switch (cmd.type) {
    case 'navigate': {
      const url = new URL(cmd.url, appUrl).href;
      const why = urlRefusal(url);
      if (why) return { ok: false, error: `refused: ${why}` };
      const r = await page.goto(url, { timeout: 15000 });
      await settle(page);
      return { ok: true, status: r?.status(), url: redactUrl(page.url()) };
    }
    case 'click': await locate(page, cmd.target).click({ timeout: 10000 }); await settle(page); return { ok: true, url: redactUrl(page.url()) };
    case 'fill':
      for (const v of secretSet) if (v && cmd.value.includes(v)) return { ok: false, error: 'refused: value matches the secret set' };
      await locate(page, cmd.target).fill(cmd.value, { timeout: 10000 });
      return { ok: true };
    case 'snapshot': {
      const aria = await page.locator('body').ariaSnapshot({ timeout: 5000 });
      return { ok: true, title: redact(await page.title()), url: redactUrl(page.url()), aria: redact(aria).slice(0, 1500) };
    }
    case 'probe': return { ok: true, probes: await ctxForProbe() };
    case 'end': return { ok: true };
  }
}

// ---------- main ----------
async function main() {
  log(`app ${appUrl.origin}, server ${server}, allowedHosts ${[...allowed].join(' ')}`);
  // OIDC: one token, audience = the server origin
  let t = Date.now();
  const idToken = await mintOidc(server);
  timings.oidcMintMs = Date.now() - t;

  // Scrub the step's own environment
  for (const k of Object.keys(process.env)) if (SCRUB.test(k)) delete process.env[k];
  const tokenScrub = {
    namesAtStart: startEnvNames.filter((n) => SENSITIVE.test(n) && !n.startsWith('GITHUB_') && !n.startsWith('RUNNER_')),
    presentInProcessEnvAfterDelete: ['ACTIONS_ID_TOKEN_REQUEST_TOKEN', 'ACTIONS_ID_TOKEN_REQUEST_URL', 'ACTIONS_RUNTIME_TOKEN', 'CYCLOPS_SECRET_DEMO_PASSWORD'].filter((n) => n in process.env),
    stillInOwnProcSelfEnvironAfterDelete: isLinux ? procEnvNames('self').filter((n) => /^(ACTIONS_ID_TOKEN|ACTIONS_RUNTIME|CYCLOPS_)/.test(n)) : 'not linux',
    actionProcessEnvNamesAtStart: startEnvNames,
  };

  // Sign in
  t = Date.now();
  const sres = await api('POST', '/session', { token: idToken });
  if (!sres.ok) throw new Error(`sign-in refused: ${sres.status} ${await sres.text()}`);
  const session = await sres.json();
  timings.signInMs = Date.now() - t;
  bearer = session.bearer;
  secretSet.add(bearer);
  const replay = await api('POST', '/session', { token: idToken }, { retries: 0 });
  tokenScrub.sameTokenReplayStatus = replay.status;
  log(`signed in: session ${session.session}; token replay -> ${replay.status}`);

  // Install Playwright + Chromium
  t = Date.now();
  const { chromium } = installPlaywright();
  timings.playwrightTotalInstallMs = Date.now() - t;

  // Env probes: A = default launch() without scrubbing, B = default launch() after scrubbing, C = explicit env
  const envProbes = [
    await chromiumEnvProbe(chromium, 'A: launch() with the unscrubbed step env (Playwright default = process.env)', { env: ORIGINAL_ENV }),
    await chromiumEnvProbe(chromium, 'B: launch() default, after deleting from process.env', {}),
    await chromiumEnvProbe(chromium, 'C: launch({ env: { PATH, HOME } })', { env: { PATH: process.env.PATH, HOME: process.env.HOME || '/tmp' } }),
  ];
  await startMocks();

  // Node-side: is IMDS reachable from the runner at all? (status only, body never read)
  let imdsFromNode;
  try { const r = await fetch(IMDS, { headers: { Metadata: 'true' }, signal: AbortSignal.timeout(3000) }); imdsFromNode = `status ${r.status}`; await r.body?.cancel(); }
  catch (e) { imdsFromNode = `error: ${e.cause?.code || e.name}`; }

  // Hardened browser for login and exploration
  const browser = await chromium.launch({
    env: { PATH: process.env.PATH, HOME: process.env.HOME || '/tmp' },
    args: [`--host-resolver-rules=${await hostResolverRules(allowed)}`, '--no-proxy-server'],
  });
  t = Date.now();
  const storageState = await deterministicLogin(browser);
  timings.deterministicLoginMs = Date.now() - t;
  const ctx = await browser.newContext({ storageState, serviceWorkers: 'block', acceptDownloads: false });
  const exploreBlocked = [];
  await hardenContext(ctx, urlRefusal, exploreBlocked);
  const page = await ctx.newPage();
  trackInflight(page);
  await page.goto(appUrl.href);

  const safe = (f) => f().catch((e) => ({ probeError: redact(String(e.message).split('\n')[0]).slice(0, 300) }));
  const runProbes = async () => ({
    tokenScrub, envProbes, imdsFromNode,
    file: await safe(() => fileProbes(chromium)),
    netRaw: await safe(() => netProbes(chromium, 'raw')),
    netHardenedContinue: await safe(() => netProbes(chromium, 'hardened-continue')),
    netHardenedFetch: await safe(() => netProbes(chromium, 'hardened-fetch')),
  });

  // Long-poll loop
  timings.readyForCommandsMs = Date.now() - T0;
  let after = 0;
  const lat = [];
  for (;;) {
    const p0 = Date.now();
    const r = await api('GET', `/commands?session=${session.session}&after=${after}`, undefined, { timeoutMs: 40_000 });
    if (r.status === 204) continue;
    if (!r.ok) throw new Error(`poll failed ${r.status}`);
    const cmd = await r.json();
    const pollMs = Date.now() - p0;
    if (!Number.isInteger(cmd.seq) || cmd.seq <= after) continue; // at most once per seq
    after = cmd.seq;
    const e0 = Date.now();
    let result;
    try { result = await execute(cmd, page, runProbes); } catch (e) { result = { ok: false, error: redact(String(e.message).split('\n')[0]).slice(0, 300) }; }
    const execMs = Date.now() - e0;
    if (cmd.type === 'end') { timings.totalStepMs = Date.now() - T0; result.timings = timings; result.exploreRouteBlocked = exploreBlocked; }
    const body = JSON.parse(redact(JSON.stringify({ seq: cmd.seq, execMs, pollMs, result })));
    const pr = await api('POST', `/results?session=${session.session}`, body);
    lat.push({ seq: cmd.seq, type: cmd.type, execMs, ok: result.ok });
    log(`#${cmd.seq} ${cmd.type} ${result.ok ? 'ok' : 'FAILED: ' + result.error} exec=${execMs}ms poll=${pollMs}ms post=${pr.status}`);
    if (cmd.type === 'end') break;
  }
  await browser.close();
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## cyclops-action spike\n\n\`\`\`json\n${redact(JSON.stringify({ timings, commands: lat }, null, 2))}\n\`\`\`\n`);
  }
  log(`done: ${JSON.stringify(timings)}`);
  process.exit(0);
}

main().catch((e) => { process.stdout.write(`::error::${redact(String(e?.stack || e)).slice(0, 2000)}\n`); process.exit(1); });

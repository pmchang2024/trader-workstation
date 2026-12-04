// Server routes for the research agents: run the pipeline, keep the latest ideas, read and save targets.
const fs = require('fs'), path = require('path'), os = require('os');
const research = require('./research.js');

const DIR = process.env.TWS_DATA_DIR || (process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Application Support', 'Trader Workstation')
  : path.join(os.homedir(), '.trader-workstation'));
const IDEAS = path.join(DIR, 'ideas.json'), TARGETS = path.join(DIR, 'targets.json'), MEMORY = path.join(DIR, 'memory.json');
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, o) => { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(f, JSON.stringify(o, null, 1)); };
const targets = () => research.cleanTargets(readJSON(TARGETS, research.DEFAULT_TARGETS));

const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
function readBody(req) {
  return new Promise((ok, no) => { let b = ''; req.on('data', d => { b += d; if (b.length > 20000) { no(new Error('body too large')); req.destroy(); } });
    req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch { no(new Error('bad JSON')); } }); req.on('error', no); });
}
function trusted(req, port) {
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (!hosts.has(req.headers.host)) return false;
  const o = req.headers.origin; if (o && !hosts.has(o.replace(/^https?:\/\//, ''))) return false;
  return req.headers['x-tws'] === '1';
}

let running = null, remote = { url: '', at: 0, data: null };
async function fromGitHub(url) {                                   // optional: ideas written by the GitHub workflow
  if (!url) return null;
  if (remote.url === url && Date.now() - remote.at < 5 * 60000) return remote.data;
  let data = null;
  try { const r = await fetch(url, { signal: AbortSignal.timeout(8000) }); if (r.ok) { const j = await r.json(); if (Array.isArray(j.ideas) && typeof j.at === 'number') data = { ...j, source: 'GitHub' }; } } catch {}
  remote = { url, at: Date.now(), data }; return data;
}

async function latest() {                                           // the newest research result (this Mac or the GitHub workflow), used by Autopilot
  const T = targets(), local = readJSON(IDEAS, null), gh = await fromGitHub(T.github_ideas_url);
  return gh && (!local || gh.at > local.at) ? gh : local;
}

async function handle(req, res, u, port) {
  if (!u.pathname.startsWith('/api/agents/')) return false;
  if (req.method === 'OPTIONS' || !trusted(req, port)) { send(res, 403, { error: 'forbidden' }); return true; }
  const route = u.pathname.slice(12);
  try {
    if (route === 'ideas') {
      return send(res, 200, { running: !!running, targets: targets(), wide: research.WIDE.length, setups: research.SETUPS, nodes: research.NODE_INFO, result: await latest() }), true;
    }
    if (route === 'run' && req.method === 'POST') {
      const b = await readBody(req), watch = Array.isArray(b.watch) ? b.watch.slice(0, 40).map(String) : [];
      if (!running) running = (fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }), research.run(targets(), { watch, memoryFile: MEMORY })).then(r => { writeJSON(IDEAS, r); return r; }).finally(() => { running = null; });
      return send(res, 200, { result: await running }), true;
    }
    if (route === 'targets' && req.method === 'POST') { const T = research.cleanTargets(await readBody(req)); writeJSON(TARGETS, T); return send(res, 200, { targets: T }), true; }
    send(res, 404, { error: 'unknown agents route' }); return true;
  } catch (e) { send(res, 500, { error: e.message }); return true; }
}
module.exports = { handle, latest };

// Cloud Autopilot, one small server with two doors:
//   POST /autopilot/tick     called by the database schedule every 30 seconds (needs the schedule's own token)
//   POST /autopilot/control  called by the phone page (needs your login); body: { action: status|start|pause|stop|estop|reset|rules }
// Deployed with JWT checking off at the gateway because both doors do their own checks below.
import { makeHost } from './host.js';
import { tick, control } from './engine.js';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Max-Age': '86400' };
const send = (code: number, obj: unknown) => new Response(JSON.stringify(obj), { status: code, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return send(405, { error: 'POST only' });
  const path = new URL(req.url).pathname, h = makeHost(Deno.env.toObject());
  try {
    if (path.endsWith('/tick')) {
      const got = req.headers.get('x-ap-cron') || '', want = await h.cronToken();
      if (!want || got.length !== want.length || got !== want) return send(401, { error: 'not allowed' });
      return send(200, (await tick(h)) || { ran: true });
    }
    if (path.endsWith('/control')) {
      const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (!(await h.owner(token))) return send(401, { error: 'Sign in first.' });
      const body = await req.json().catch(() => ({}));
      return send(200, await control(h, String(body.action || 'status'), body));
    }
    return send(404, { error: 'not found' });
  } catch (e) {
    const err = e as Error & { http?: number };
    if (!err.http) console.error('[autopilot] ' + err.message);
    return send(err.http || 500, { error: err.http ? err.message : 'Something went wrong on the server. Try again in a moment.' });
  }
});

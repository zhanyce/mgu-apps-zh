/**
 * QM install counter (Cloudflare Worker + one KV namespace bound as STATS).
 *
 *   POST /report  {app, v, hmi, first, firstMonth}   from the QM app, once a car a day (qm_checkin.js)
 *   GET  /        a small page with the totals        GET /stats.json  the same as JSON
 *
 * Kept: only counters per day and month (cars today, new installs, cars this month; per version and iDrive 7 / 8).
 * Never kept or logged: the report itself, the IP address, anything that could name a car or a person.
 * Set the secret VIEW_KEY to keep the page to yourself (open /?key=...); without it the page is public.
 */
const ok = (body, type) => new Response(body, { headers: { 'content-type': type || 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
const clean = (s, max) => String(s == null ? '' : s).replace(/[^0-9A-Za-z._-]/g, '').slice(0, max || 16) || '?';

async function bump(env, key) {
    const n = parseInt((await env.STATS.get(key)) || '0', 10) + 1;
    await env.STATS.put(key, String(n));
}

async function report(req, env) {
    let b;
    try { b = await req.json(); } catch (e) { return new Response('bad', { status: 400 }); }
    if (!b || b.app !== 'qm_motorsport') return new Response('bad', { status: 400 });
    const day = new Date().toISOString().slice(0, 10), month = day.slice(0, 7);
    const v = clean(b.v), hmi = b.hmi === 'ID7' || b.hmi === 'ID8' ? b.hmi : '?';
    const keys = ['day:' + day, 'day:' + day + ':' + hmi, 'dayv:' + day + ':' + v];
    if (b.first === true) keys.push('new:' + day, 'new:' + month, 'new:total');
    if (b.firstMonth === true) keys.push('month:' + month, 'month:' + month + ':' + hmi, 'monthv:' + month + ':' + v);
    for (const k of keys) await bump(env, k);       // (KV is not atomic: two cars in the same second may count once)
    return ok('counted');
}

async function totals(env) {
    const day = new Date().toISOString().slice(0, 10), month = day.slice(0, 7);
    const g = async (k) => parseInt((await env.STATS.get(k)) || '0', 10);
    const versions = {};
    for (const p of ['monthv:' + month + ':']) {
        const l = await env.STATS.list({ prefix: p });
        for (const k of l.keys) versions[k.name.slice(p.length)] = await g(k.name);
    }
    const last7 = [];
    for (let i = 6; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10); last7.push({ day: d, cars: await g('day:' + d), newInstalls: await g('new:' + d) }); }
    return {
        today: { cars: await g('day:' + day), iDrive7: await g('day:' + day + ':ID7'), iDrive8: await g('day:' + day + ':ID8'), newInstalls: await g('new:' + day) },
        thisMonth: { cars: await g('month:' + month), iDrive7: await g('month:' + month + ':ID7'), iDrive8: await g('month:' + month + ':ID8'), newInstalls: await g('new:' + month), versions },
        installsEver: await g('new:total'), last7,
    };
}

function page(t) {
    const row = (a, b) => '<tr><td>' + a + '</td><td><b>' + b + '</b></td></tr>';
    const v = Object.keys(t.thisMonth.versions).sort().reverse().map((k) => row('v' + k, t.thisMonth.versions[k])).join('');
    const d = t.last7.map((x) => row(x.day, x.cars + ' cars · ' + x.newInstalls + ' new')).join('');
    return '<!doctype html><meta name="viewport" content="width=device-width"><title>QM installs</title>' +
        '<style>body{font:16px system-ui;background:#0b0c0e;color:#f4f0e6;margin:24px}h1{color:#f5b814;font-size:22px}td{padding:4px 14px 4px 0}h2{font-size:15px;color:#9ea2a9;margin-top:22px}</style>' +
        '<h1>Queensland Motorsport app</h1><table>' + row('Installs ever', t.installsEver) + row('Cars this month', t.thisMonth.cars + ' (iDrive 7 ' + t.thisMonth.iDrive7 + ' · iDrive 8 ' + t.thisMonth.iDrive8 + ')') +
        row('Cars today', t.today.cars) + row('New this month', t.thisMonth.newInstalls) + '</table><h2>LAST 7 DAYS</h2><table>' + d + '</table><h2>VERSIONS THIS MONTH</h2><table>' + v + '</table>';
}

export default {
    async fetch(req, env) {
        const u = new URL(req.url);
        if (req.method === 'POST' && u.pathname === '/report') return report(req, env);
        if (req.method !== 'GET') return new Response('no', { status: 405 });
        if (env.VIEW_KEY && u.searchParams.get('key') !== env.VIEW_KEY) return new Response('not found', { status: 404 });
        const t = await totals(env);
        if (u.pathname === '/stats.json') return ok(JSON.stringify(t, null, 1), 'application/json');
        return ok(page(t), 'text/html; charset=utf-8');
    },
};

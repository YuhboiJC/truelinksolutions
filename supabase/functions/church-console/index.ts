// TrueLink HQ → church dashboard bridge. Deployed in HQ's Supabase project
// (truelinksolutions, zjgxafxajnndfwolvvjs) as `church-console`, verify_jwt off.
//
// HQ's Churches tab calls this with the HQ login's token:
//   supabase.functions.invoke('church-console', { body: { action: 'list' } })
// It checks the login is on HQ's team list (public.admins), then forwards the
// body to the church dashboard's church-admin function with the shared secret
// (app_settings.church_console_key = HQ_BRIDGE_SECRET in the dashboard project)
// and the HQ user's email, which the dashboard records in its staff_audit log.
// Actions: see truelink-dashboard/supabase/functions/church-admin/index.ts.
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';

const DASHBOARD = 'https://ilqpecpausbqrdhsusqz.supabase.co/functions/v1/church-admin';
const ALLOWED_ORIGINS = ['https://truelinksolutions.com', 'https://www.truelinksolutions.com', 'http://localhost:5174'];

const cors = (req: Request) => {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
};
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  if (req.method !== 'POST') return json(req, { error: 'Use POST.' }, 405);
  try {
    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: { user } } = await db.auth.getUser(token);
    const email = user?.email?.toLowerCase();
    if (!email) return json(req, { error: 'Please sign in again.' }, 401);
    const { data: member } = await db.from('admins').select('email').eq('email', email).maybeSingle();
    if (!member) return json(req, { error: 'Only the TrueLink team can manage churches.' }, 403);

    const { data: setting } = await db.from('app_settings').select('value').eq('key', 'church_console_key').maybeSingle();
    const key = typeof setting?.value === 'string' ? setting.value : '';
    if (key.length < 32) return json(req, { error: 'The church console isn’t connected yet (church_console_key).' }, 500);

    const body = await req.text();
    const res = await fetch(DASHBOARD, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-truelink-hq-key': key, 'x-truelink-hq-user': email },
      body: body || '{}',
    });
    return new Response(await res.text(), { status: res.status, headers: { ...cors(req), 'Content-Type': 'application/json' } });
  } catch (err) {
    console.error(err);
    return json(req, { error: 'Something went wrong. Please try again.' }, 500);
  }
});

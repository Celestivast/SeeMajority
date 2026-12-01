// Supabase Edge Function: submit-response
// 作用：在服务端校验 Turnstile token，通过后才写入 responses / answers。
//
// 为什么需要它：
//   Turnstile 的 Secret Key 绝不能放在前端，否则形同虚设。
//   改为前端只拿 Site Key 换 token，本函数用 Secret 向 Cloudflare 验证 token 真伪，
//   验证通过才落库，脚本刷量在服务端就被挡住。
//
// 部署：
//   supabase functions deploy submit-response
//   supabase secrets set TURNSTILE_SECRET=<你的 Secret Key>
//
// 环境变量（Supabase 自动注入）：
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  try {
    const { turnstileToken, answers } = await req.json();

    // ---------- 1. 基础参数校验 ----------
    if (!turnstileToken || typeof turnstileToken !== 'string') {
      return json({ error: 'missing turnstile token' }, 400);
    }
    if (!Array.isArray(answers) || answers.length === 0) {
      return json({ error: 'answers required' }, 400);
    }
    if (answers.length > 100) {
      return json({ error: 'too many answers' }, 400);
    }
    for (const a of answers) {
      if (
        typeof a.question_id !== 'string' ||
        !Number.isInteger(a.first_option_index) ||
        !Number.isInteger(a.second_option_index) ||
        a.first_option_index < 0 || a.first_option_index > 9 ||
        a.second_option_index < 0 || a.second_option_index > 9
      ) {
        return json({ error: 'invalid answer payload' }, 400);
      }
    }

    // ---------- 2. 向 Cloudflare 验证 token ----------
    const secret = Deno.env.get('TURNSTILE_SECRET');
    if (!secret) return json({ error: 'server misconfigured' }, 500);

    const form = new FormData();
    form.append('secret', secret);
    form.append('response', turnstileToken);
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (ip) form.append('remoteip', ip);

    const verifyRes = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      { method: 'POST', body: form }
    );
    const verdict = await verifyRes.json();

    if (!verdict.success) {
      return json({ error: 'turnstile verification failed', codes: verdict['error-codes'] }, 403);
    }

    // ---------- 3. 用 service role 写入（绕过 RLS） ----------
    // 新版项目用 SUPABASE_SECRET_KEYS（JSON 字典），老版用 SUPABASE_SERVICE_ROLE_KEY。
    // 两者都兼容，取到任意一个即可。
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
      ?? (() => {
        try {
          const dict = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}');
          return Object.values(dict)[0] as string | undefined;
        } catch { return undefined; }
      })();
    if (!serviceKey) return json({ error: 'server misconfigured: no service key' }, 500);

    const admin = createClient(Deno.env.get('SUPABASE_URL')!, serviceKey);

    const responseId = crypto.randomUUID();

    const { error: respErr } = await admin
      .from('responses')
      .insert({ id: responseId });
    if (respErr) return json({ error: respErr.message }, 500);

    const rows = answers.map((a) => ({
      response_id: responseId,
      question_id: a.question_id,
      first_option_index: a.first_option_index,
      second_option_index: a.second_option_index,
    }));

    const { error: ansErr } = await admin.from('answers').insert(rows);
    if (ansErr) return json({ error: ansErr.message }, 500);

    return json({ ok: true, responseId });
  } catch (e) {
    return json({ error: e?.message ?? 'unexpected error' }, 500);
  }
});

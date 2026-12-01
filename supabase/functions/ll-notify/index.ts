// SMS « c'est prêt » via Brevo. Secrets : BREVO_API_KEY, (option) SMS_SENDER = "LUMIERES" (11 caractères max).
// Puis dans Vercel : VITE_NOTIFY_URL = https://<projet>.supabase.co/functions/v1/ll-notify
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, authorization, apikey' }
// Déployer sans vérification JWT : supabase functions deploy ll-notify --no-verify-jwt
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const key = Deno.env.get('BREVO_API_KEY')
  if (!key) return new Response(JSON.stringify({ ok: false, reason: 'no key' }), { status: 200, headers: cors })
  const { phone, num, name } = await req.json()
  let to = String(phone || '').replace(/[\s.-]/g, '')
  if (to.startsWith('0')) to = '33' + to.slice(1)
  to = to.replace(/^\+|^00/, '')
  if (!/^33[67]\d{8}$/.test(to)) return new Response(JSON.stringify({ ok: false, reason: 'bad phone' }), { status: 400, headers: cors })
  const n = String(num).padStart(3, '0')
  const r = await fetch('https://api.brevo.com/v3/transactionalSMS/sms', {
    method: 'POST', headers: { 'api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ sender: Deno.env.get('SMS_SENDER') || 'LUMIERES', recipient: to, type: 'transactional',
      content: `${name ? name + ', v' : 'V'}otre commande n°${n} est prête ! Elle vous attend au comptoir. — Les Lumières` }),
  })
  return new Response(JSON.stringify({ ok: r.ok }), { status: r.ok ? 200 : 502, headers: cors })
})

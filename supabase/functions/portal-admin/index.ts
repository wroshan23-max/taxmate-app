// ═══════════════════════════════════════════════════════════
//  TaxMate — portal-admin Edge Function
//  Creates / manages logins with the official Supabase Admin API.
//  The service-role key is provided automatically by Supabase to
//  Edge Functions and never reaches the browser.
//
//  Public actions (token based):  accept_invite, reset_password
//  Public (V94): books_signup — anyone signs up for TaxMate Books at /books
//  V95: books_join (public, invite link) · books_family_login (signed-in family Admin)
//  Admin actions (caller must be an admin): list_users, set_role, delete_user
//  V70: set_role / delete_user need a full admin (not staff)
//  V86: create_temp_login / reset_temp_password — client login with a one-time (temporary) password;
//       the client chooses at the first sign-in to set a new password or keep it (profiles.temp_password_at)
//  V98: self_reset (public, "Forgot password?" → email link) · verify_resend (signed-in, confirm-email link,
//       optional email fix) · books_delete_me (signed-in Books-only user deletes their account) ·
//       mail_outbox (pg_cron every 15 min with x-cron-key: Books trial / plan / payment emails)
//       Emails go through Brevo or Resend (secrets BREVO_API_KEY / RESEND_API_KEY) and the sender in
//       Settings → Email reminders — the same as the "reminders" function.
// ═══════════════════════════════════════════════════════════
import { createClient } from 'npm:@supabase/supabase-js@2.49.4';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
// Always 200 so the app can show our message; failures carry { error }
const reply = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...cors, 'Content-Type': 'application/json' } });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// V86: readable random password, e.g. "Kx7m-Q4tz-9Wpe" (no 0/O, 1/l/I); crypto-strong, ~70 bits
function tempPassword(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const groups: string[] = [];
  for (let g = 0; g < 3; g++) {
    const b = crypto.getRandomValues(new Uint32Array(4));
    let x = '';
    for (const v of b) x += A[v % A.length];
    groups.push(x);
  }
  // make sure it has a digit, an upper and a lower case letter (some password policies require them)
  const p = groups.join('-');
  return /\d/.test(p) && /[A-Z]/.test(p) && /[a-z]/.test(p) ? p : tempPassword();
}


// ── V98: email (same provider + settings as the "reminders" function) ──
const APP = 'https://app.taxmatesolutions.com';
const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const firstName = (n: unknown) => String(n ?? '').trim().split(/\s+/)[0] || 'there';
const rs = (n: unknown) => `Rs. ${Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const niceDate = (iso: unknown) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '');
const slToday = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
type MailCfg = { cfg: Record<string, any>; firm: string };

async function mailCfg(admin: any): Promise<MailCfg> {
  const [{ data: st }, { data: fr }] = await Promise.all([
    admin.from('app_settings').select('value').eq('key', 'email').maybeSingle(),
    admin.from('app_settings').select('value').eq('key', 'firm').maybeSingle(),
  ]);
  return { cfg: (st?.value ?? {}) as Record<string, any>, firm: (fr?.value as any)?.name || 'TaxMate Solutions' };
}
const mailReady = (m: MailCfg) => !!m.cfg.from_email && !!(Deno.env.get('BREVO_API_KEY') || Deno.env.get('RESEND_API_KEY'));

function layout(firm: string, title: string, bodyHtml: string, cta?: { label: string; url: string }, foot?: string, books = true) {
  return `<!doctype html><html><body style="margin:0;background:#f3f4f6;font-family:Segoe UI,Arial,sans-serif;color:#1f2937">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px"><tr><td align="center">
<table width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:linear-gradient(135deg,#1e3a8a,#312e81);background-color:#1e3a8a;padding:20px 24px;color:#fff;font-size:22px;font-weight:900">Tax<span style="color:#eab308">Mate</span>${books ? ' <span style="font-size:14px;font-weight:700;color:#c7d2fe">Books</span>' : ''}
<div style="font-size:12px;font-weight:400;color:#c7d2fe">${esc(firm)}</div></td></tr>
<tr><td style="padding:24px"><div style="font-size:18px;font-weight:800;color:#1e3a8a;margin-bottom:10px">${esc(title)}</div>
<div style="font-size:14px;line-height:1.6">${bodyHtml}</div>
${cta ? `<div style="margin-top:20px"><a href="${cta.url}" style="display:inline-block;background:#eab308;color:#1e3a8a;font-weight:800;text-decoration:none;padding:12px 20px;border-radius:10px">${esc(cta.label)}</a></div>
<div style="margin-top:10px;font-size:11px;color:#6b7280;word-break:break-all">Button not working? Copy this link: ${esc(cta.url)}</div>` : ''}
</td></tr>
<tr><td style="padding:14px 24px;background:#f9fafb;font-size:11px;color:#6b7280">${foot ?? `An account email from ${esc(firm)} for your TaxMate login.`}</td></tr>
</table></td></tr></table></body></html>`;
}
const REMINDER_FOOT = (firm: string) => `You receive this because you have a TaxMate Books account with ${esc(firm)}. To stop reminder emails: open the app → Security → Email reminders.`;

async function sendMail(m: MailCfg, to: string, subject: string, html: string) {
  const brevo = Deno.env.get('BREVO_API_KEY'), resend = Deno.env.get('RESEND_API_KEY');
  const fromName = m.cfg.from_name || 'TaxMate Solutions', fromEmail = m.cfg.from_email;
  if (!fromEmail) throw new Error('Sender email not set (Settings → Email reminders).');
  if (brevo) {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST', headers: { 'api-key': brevo, 'Content-Type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ sender: { name: fromName, email: fromEmail }, to: [{ email: to }], subject, htmlContent: html, ...(m.cfg.reply_to ? { replyTo: { email: m.cfg.reply_to } } : {}) }),
    });
    if (!r.ok) throw new Error(`Brevo ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  if (resend) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: `${fromName} <${fromEmail}>`, to: [to], subject, html, ...(m.cfg.reply_to ? { reply_to: m.cfg.reply_to } : {}) }),
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  throw new Error('No email provider key (add BREVO_API_KEY or RESEND_API_KEY in Supabase secrets).');
}

// send + write to email_log (Settings → Email reminders shows it); never throws
async function mailAndLog(admin: any, m: MailCfg, o: { to: string; subject: string; html: string; kind: string; ref: string; client_id?: string | null }) {
  try {
    await sendMail(m, o.to, o.subject, o.html);
    await admin.from('email_log').insert({ client_id: o.client_id ?? null, kind: o.kind, ref: o.ref, to_email: o.to, subject: o.subject, status: 'sent' });
    return null;
  } catch (e) {
    const msg = (e as Error).message;
    await admin.from('email_log').insert({ client_id: o.client_id ?? null, kind: o.kind, ref: `${o.ref}-${Date.now()}`, to_email: o.to, subject: o.subject, status: 'failed', error: msg.slice(0, 300) });
    return msg;
  }
}

const verifyEmailHtml = (m: MailCfg, name: string, token: string, welcome: boolean, trial?: { plan?: string | null; ends?: string | null }) => layout(m.firm,
  welcome ? 'Welcome to TaxMate Books 🎉' : 'Confirm your email',
  `<p>Hi ${esc(firstName(name))},</p>` +
  (welcome ? `<p>Your TaxMate Books account is ready.${trial?.ends ? ` You have a <b>free ${esc(trial.plan ? trial.plan + ' ' : '')}trial until ${niceDate(trial.ends)}</b> — every feature is open.` : ''}</p>` : '') +
  `<p>Please <b>confirm your email address</b>. Then you can always get a new password by email if you forget it.</p>` +
  (welcome ? `<p style="margin:16px 0 6px;font-weight:700">Start in 3 minutes</p><ol style="margin:0;padding-left:20px"><li>Add your money accounts (cash, bank, card).</li><li>Record today's spending — one tap per entry.</li><li>Put the app on your phone (Install), and switch on reminders.</li></ol>
  <p style="color:#6b7280;font-size:13px">ඔබේ TaxMate Books ගිණුම සූදානම්. කරුණාකර ඔබේ email එක තහවුරු කරන්න (Confirm my email).</p>` : '<p style="color:#6b7280;font-size:13px">කරුණාකර ඔබේ email එක තහවුරු කරන්න.</p>') +
  `<p style="font-size:12px;color:#6b7280">This link works for 7 days. Didn't sign up? You can ignore this email.</p>`,
  { label: 'Confirm my email', url: `${APP}/verify-email/${token}` });

async function ipHashOf(req: Request, salt: string) {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ip));
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
}

// Books emails waiting in books_mail (trial / plan ending, payment received)
function booksMailFor(m: MailCfg, r: any): { subject: string; html: string } | null {
  const hi = `<p>Hi ${esc(firstName(r.full_name))},</p>`;
  const planUrl = { label: 'Choose a plan', url: `${APP}/client/books?tab=plan` };
  const foot = REMINDER_FOOT(m.firm);
  const free = `the <b>Free plan</b> (1 account, ${esc(r.free_entries)} entries a month)`;
  const days = Number(r.data?.days ?? 0);
  if (r.kind === 'trial_soon') {
    const when = days === 1 ? 'tomorrow' : `in ${days} days`;
    return { subject: `Your TaxMate Books free trial ends ${when}`, html: layout(m.firm, `Your free trial ends ${when}`,
      `${hi}<p>Your free ${esc(r.trial_name || '')} trial ends on <b>${niceDate(r.trial_ends)}</b>.</p><p>Choose a plan to keep unlimited entries, all your accounts and every report. If you do nothing, you move to ${free} — <b>your records stay safe</b>.</p><p style="color:#6b7280;font-size:13px">Trial එක අවසන් වීමට පෙර plan එකක් තෝරන්න. ඔබේ දත්ත ආරක්ෂිතයි.</p>`, planUrl, foot) };
  }
  if (r.kind === 'trial_end') return { subject: 'Your TaxMate Books free trial has ended', html: layout(m.firm, 'Your free trial has ended',
    `${hi}<p>You are on ${free} now. Everything you recorded is safe.</p><p>Choose a plan any time for unlimited entries — from Rs. 490 a month.</p><p style="color:#6b7280;font-size:13px">ඔබ දැන් Free plan එකේ. Plan එකක් තෝරලා නැවත සියල්ල භාවිතා කරන්න.</p>`, planUrl, foot) };
  if (r.kind === 'plan_soon') {
    const when = days === 1 ? 'tomorrow' : `on ${niceDate(r.paid_until)}`;
    return { subject: `Your TaxMate Books ${r.plan_name || ''} plan ends ${when}`.replace(/\s+/g, ' '), html: layout(m.firm, `Your plan ends ${when}`,
      `${hi}<p>Your <b>${esc(r.plan_name || 'Books')}</b> plan runs until <b>${niceDate(r.paid_until)}</b>.</p><p>Renew in one tap so nothing stops. Already paid? Thank you — it will show once the payment is confirmed.</p><p style="color:#6b7280;font-size:13px">ඔබේ plan එක ${esc(String(r.paid_until ?? ''))} අවසන් වේ — renew කරන්න.</p>`, { label: 'Renew my plan', url: planUrl.url }, foot) };
  }
  if (r.kind === 'plan_end') return { subject: `Your TaxMate Books ${r.plan_name || ''} plan has ended`.replace(/\s+/g, ' '), html: layout(m.firm, 'Your plan has ended',
    `${hi}<p>Your <b>${esc(r.plan_name || 'Books')}</b> plan ended on ${niceDate(r.paid_until)}. You are on ${free} now — <b>your records are safe</b>.</p><p>Renew any time to carry on where you left off.</p>`, { label: 'Renew my plan', url: planUrl.url }, foot) };
  if (r.kind === 'paid') {
    const d = r.data ?? {};
    const what = d.kind === 'upgrade' || d.kind === 'switch' ? `change to the <b>${esc(d.plan)}</b> plan` : `<b>${esc(d.plan)}</b> plan — ${Number(d.months) === 12 ? '1 year' : `${esc(d.months)} month${Number(d.months) === 1 ? '' : 's'}`}`;
    return { subject: `Payment received — thank you (TaxMate Books ${d.plan ?? ''})`.replace(/\s+\)/, ')'), html: layout(m.firm, 'Payment received ✅',
      `${hi}<p>Thank you! We received <b>${rs(d.price)}</b> for your ${what}.</p>
      <table cellpadding="0" cellspacing="0" style="background:#f3f4f6;border-radius:10px;padding:10px 14px;font-size:13px">${d.invoice_no ? `<tr><td style="padding:2px 12px 2px 0;color:#6b7280">Invoice</td><td><b>${esc(d.invoice_no)}</b></td></tr>` : ''}
      ${r.plan_name ? `<tr><td style="padding:2px 12px 2px 0;color:#6b7280">Plan now</td><td><b>${esc(r.plan_name)}</b></td></tr>` : ''}
      ${r.paid_until ? `<tr><td style="padding:2px 12px 2px 0;color:#6b7280">Runs until</td><td><b>${niceDate(r.paid_until)}</b></td></tr>` : ''}</table>
      <p style="color:#6b7280;font-size:13px">ගෙවීම ලැබුණා — ස්තූතියි!</p>`, { label: 'Open TaxMate Books', url: `${APP}/client/books` }, `A payment receipt from ${esc(m.firm)} for your TaxMate Books account.`) };
  }
  return null;
}

// is this waiting reminder still true? (renewed, upgraded, or the TaxMate add-on since)
function stillDue(r: any): boolean {
  if (r.kind === 'paid') return true;
  if (r.taxmate_addon) return false;
  const today = slToday();
  const m = String(r.ref ?? '').match(/:(p|t)(\d{4}-\d{2}-\d{2}):/);
  if (!m) return false;
  if (m[1] === 'p') return String(r.paid_until ?? '') === m[2];
  return String(r.trial_ends ?? '') === m[2] && !(r.paid_until && String(r.paid_until) >= today);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'POST only' });

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const body = await req.json();
    const action = String(body?.action ?? '');

    // ── Public: client sets a password from an invite link ──
    if (action === 'accept_invite') {
      const { token, password } = body;
      if (!UUID_RE.test(token ?? '')) return reply({ error: 'This invitation link is not valid.' });
      if (typeof password !== 'string' || password.length < 8) return reply({ error: 'Password must be at least 8 characters.' });

      const { data: inv } = await admin.from('portal_invites').select('*').eq('token', token).maybeSingle();
      if (!inv || inv.revoked_at) return reply({ error: 'This invitation link is not valid.' });
      if (inv.accepted_at) return reply({ error: 'This invitation was already used. Please sign in.' });
      if (new Date(inv.expires_at) < new Date()) return reply({ error: 'This invitation has expired. Please ask TaxMate for a new link.' });

      let fullName = inv.full_name;
      if (inv.client_id) {
        const { data: c } = await admin.from('clients').select('full_name, profile_id').eq('id', inv.client_id).single();
        if (c?.profile_id) return reply({ error: 'This client already has a portal login. Please sign in.' });
        fullName = c?.full_name ?? fullName;
      }

      const email = String(inv.email).trim().toLowerCase();
      const { data: created, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true, user_metadata: { full_name: fullName ?? email },
      });
      if (error || !created?.user) {
        const exists = /already|registered|exists/i.test(error?.message ?? '');
        return reply({ error: exists ? 'An account with this email already exists. Please sign in.' : (error?.message ?? 'Could not create the login.') });
      }
      const uid = created.user.id;

      // profile row is created as 'client' by the database trigger
      const patch: Record<string, unknown> = { full_name: fullName ?? email };
      if (inv.role === 'admin') patch.role = 'admin';
      await admin.from('profiles').update(patch).eq('id', uid);
      if (inv.client_id) await admin.from('clients').update({ profile_id: uid }).eq('id', inv.client_id);
      await admin.from('portal_invites').update({ accepted_at: new Date().toISOString(), accepted_user_id: uid }).eq('id', inv.id);
      return reply({ ok: true, email, role: inv.role });
    }

    // ── Public (V94): sign up for TaxMate Books at /books — login + Books account with a free trial ──
    if (action === 'books_signup') {
      const p = body?.p ?? {};
      if (p.website) return reply({ ok: true });   // honeypot filled → a bot; pretend it worked
      const email = String(p.email ?? '').trim().toLowerCase();
      const password = String(p.password ?? '');
      const fullName = String(p.full_name ?? '').trim().slice(0, 120);
      if (fullName.length < 2) return reply({ error: 'Please enter your name.' });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return reply({ error: 'Please check the email address.' });
      if (password.length < 8 || password.length > 72) return reply({ error: 'Password must be at least 8 characters.' });
      if (!p.consent) return reply({ error: 'Please tick the box to agree to the terms.' });
      const { data: cfg } = await admin.rpc('public_books_plans');
      if (cfg && cfg.signup_open === false) return reply({ error: 'Sign-up is closed right now. Please WhatsApp TaxMate.' });

      // the IP is kept only as a one-way hash, to stop mass sign-ups
      const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('taxmate-books:' + ip));
      const ipHash = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
      const hourAgo = new Date(Date.now() - 3600e3).toISOString();
      const { count: ipCount } = await admin.from('books_signup_log').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gt('created_at', hourAgo);
      if ((ipCount ?? 0) >= 5) return reply({ error: 'Too many sign-ups just now. Please try again in an hour.' });

      const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
      if (error || !created?.user) {
        const exists = /already|registered|exists/i.test(error?.message ?? '');
        return reply({ error: exists ? 'An account with this email already exists. Please sign in (TaxMate clients: use your portal login).' : (error?.message ?? 'Could not create the account.') });
      }
      const uid = created.user.id;
      const { data: res, error: e2 } = await admin.rpc('_books_signup', {
        p_user: uid, p_ip: ipHash,
        p: { full_name: fullName, email, mobile: String(p.mobile ?? '').slice(0, 30), country: String(p.country ?? '').slice(0, 60),
             currency: String(p.currency ?? '').slice(0, 3), heard: String(p.heard ?? '').slice(0, 120), ref: String(p.ref ?? '').slice(0, 40) },
      });
      if (e2) {   // undo the login so the person can try again
        await admin.auth.admin.deleteUser(uid);
        return reply({ error: /function/i.test(e2.message) ? 'Sign-up is not ready yet. Please try again later.' : e2.message });
      }
      // V98: welcome email with the "Confirm my email" link (never stops the sign-up)
      let mailed = false;
      try {
        const m = await mailCfg(admin);
        const { data: vt } = await admin.rpc('_email_verify_new', { p_user: uid, p_force: true });
        if (vt?.token && mailReady(m)) {
          const { data: tp } = await admin.rpc('public_books_plans');
          const tName = (tp?.plans ?? []).find((x: any) => x.key === res?.trial_plan)?.name ?? null;
          mailed = !(await mailAndLog(admin, m, { to: email, subject: 'Welcome to TaxMate Books — please confirm your email', html: verifyEmailHtml(m, fullName, vt.token, true, { plan: tName, ends: res?.trial_ends }), kind: 'books_welcome', ref: uid, client_id: res?.client_id ?? null }));
        }
      } catch { /* the app shows "Send again" */ }
      return reply({ ok: true, email, trial_ends: res?.trial_ends ?? null, trial_plan: res?.trial_plan ?? null, mailed });
    }

    // ── Public (V95): join a family's TaxMate Books from an invite link, as a new person ──
    if (action === 'books_join') {
      const p = body?.p ?? {};
      if (p.website) return reply({ ok: true });
      const token = String(p.token ?? '');
      const email = String(p.email ?? '').trim().toLowerCase();
      const password = String(p.password ?? '');
      const fullName = String(p.full_name ?? '').trim().slice(0, 120);
      if (!UUID_RE.test(token)) return reply({ error: 'This invite link is not valid.' });
      if (fullName.length < 2) return reply({ error: 'Please enter your name.' });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return reply({ error: 'Please check the email address.' });
      if (password.length < 8 || password.length > 72) return reply({ error: 'Password must be at least 8 characters.' });
      const { data: info } = await admin.rpc('books_invite_info', { p_token: token });
      if (!info || info.status !== 'invited') return reply({ error: info?.status === 'expired' ? 'This invite link has expired. Ask for a new one.' : info?.status === 'active' ? 'This invite was already used. Please sign in.' : 'This invite link is not valid.' });
      const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
      if (error || !created?.user) {
        const exists = /already|registered|exists/i.test(error?.message ?? '');
        return reply({ error: exists ? 'You already have an account — sign in, then open the invite link again.' : (error?.message ?? 'Could not create the account.') });
      }
      const { error: e2 } = await admin.rpc('_books_join_new', { p_user: created.user.id, p_token: token, p: { full_name: fullName, email, mobile: String(p.mobile ?? '').slice(0, 30) } });
      if (e2) { await admin.auth.admin.deleteUser(created.user.id); return reply({ error: e2.message }); }
      return reply({ ok: true, email });
    }

    // ── Signed in (V95): a Books family Admin creates a login for a family member (temporary password) ──
    if (action === 'books_family_login') {
      const jwt0 = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { data: me0 } = await admin.auth.getUser(jwt0);
      if (!me0?.user) return reply({ error: 'Please sign in again.' });
      const p = body?.p ?? {};
      const email = String(p.email ?? '').trim().toLowerCase();
      const fullName = String(p.full_name ?? '').trim().slice(0, 60);
      if (fullName.length < 1) return reply({ error: 'Enter the family member’s name.' });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return reply({ error: 'Please check the email address.' });
      const password = tempPassword();
      const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName } });
      if (error || !created?.user) {
        const exists = /already|registered|exists/i.test(error?.message ?? '');
        return reply({ error: exists ? 'This email already has an account — send them an invite link instead.' : (error?.message ?? 'Could not create the login.') });
      }
      const { error: e2 } = await admin.rpc('_books_family_add_login', {
        p_owner_user: me0.user.id, p_user: created.user.id,
        p: { full_name: fullName, email, relation: String(p.relation ?? '').slice(0, 30), role: p.role === 'viewer' ? 'viewer' : 'member',
             account_ids: Array.isArray(p.account_ids) ? p.account_ids.filter((x: unknown) => UUID_RE.test(String(x))) : [], see_all: p.see_all !== false,
             monthly_limit: Number(p.monthly_limit) > 0 ? Number(p.monthly_limit) : null },
      });
      if (e2) { await admin.auth.admin.deleteUser(created.user.id); return reply({ error: e2.message }); }
      return reply({ ok: true, email, password });
    }

    // ── Public: set a new password from a reset link ──
    if (action === 'reset_password') {
      const { token, password } = body;
      if (!UUID_RE.test(token ?? '')) return reply({ error: 'This reset link is not valid.' });
      if (typeof password !== 'string' || password.length < 8) return reply({ error: 'Password must be at least 8 characters.' });
      const { data: r } = await admin.from('password_resets').select('*').eq('token', token).maybeSingle();
      if (!r) return reply({ error: 'This reset link is not valid.' });
      if (r.used_at) return reply({ error: 'This reset link was already used.' });
      if (new Date(r.expires_at) < new Date()) return reply({ error: 'This reset link has expired. Please ask TaxMate for a new one.' });

      const { data: u, error } = await admin.auth.admin.updateUserById(r.user_id, { password });
      if (error) return reply({ error: error.message });
      await admin.from('password_resets').update({ used_at: new Date().toISOString() }).eq('user_id', r.user_id).is('used_at', null);
      await admin.rpc('_email_proved', { p_user: r.user_id });   // V98: the link came to their inbox
      return reply({ ok: true, email: u.user?.email });
    }

    // ── Public (V98): "Forgot password?" — email a reset link (1 hour). Same answer whether or not the email exists ──
    if (action === 'self_reset') {
      const email = String(body?.email ?? '').trim().toLowerCase();
      if (body?.website) return reply({ ok: true });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return reply({ error: 'Please check the email address.' });
      const m = await mailCfg(admin);
      if (!mailReady(m)) return reply({ error: 'Email is not set up yet — please WhatsApp TaxMate for a reset link.', whatsapp: true });
      const { data: r, error } = await admin.rpc('_self_reset_new', { p_email: email, p_ip: await ipHashOf(req, 'taxmate-reset:') });
      if (error) return reply({ error: /function/i.test(error.message) ? 'Run the V98 script in Supabase first.' : 'Please try again in a minute.' });
      if (r?.limited) return reply({ error: 'Too many requests. Please check your inbox (and Spam), or try again in an hour.' });
      if (r?.token) {
        await mailAndLog(admin, m, { to: r.email, subject: 'Reset your TaxMate password', kind: 'password_reset', ref: String(r.token),
          html: layout(m.firm, 'Reset your password', `<p>Hi ${esc(firstName(r.name))},</p><p>We received a request to reset the password for <b>${esc(r.email)}</b>. Tap the button to choose a new password.</p>
            <p style="font-size:12px;color:#6b7280">This link works for <b>1 hour</b> and only once. Didn't ask for it? Ignore this email — your password stays the same.</p>
            <p style="color:#6b7280;font-size:13px">නව password එකක් දාගන්න පහත බොත්තම ඔබන්න (පැය 1ක් වලංගුයි).</p>`, { label: 'Choose a new password', url: `${APP}/reset/${r.token}` }, undefined, false) });
      }
      return reply({ ok: true });
    }

    // ── pg_cron (V98): send the Books emails that are waiting (every 15 minutes) ──
    if (action === 'mail_outbox') {
      const key = req.headers.get('x-cron-key');
      const { data: okKey } = key ? await admin.rpc('check_cron_key', { p_key: key }) : { data: false };
      if (okKey !== true) return reply({ error: 'Not allowed.' });
      const m = await mailCfg(admin);
      if (!mailReady(m)) return reply({ ok: true, sent: 0, note: 'Email is not set up.' });
      const { data: added } = await admin.rpc('_books_mail_collect');
      const { data: due } = await admin.rpc('_books_mail_due', { p_limit: 60 });
      const out = { added: added ?? 0, sent: 0, skipped: 0, failed: 0 };
      for (const r of (due ?? []) as any[]) {
        const mail = booksMailFor(m, r);
        const to = String(r.to_email ?? '');
        const reminder = r.kind !== 'paid';
        if (!mail || !/@/.test(to) || !stillDue(r) || (reminder && r.opt_out)) {
          await admin.rpc('_books_mail_mark', { p_id: r.id, p_status: 'skipped', p_error: !mail ? 'unknown kind' : !/@/.test(to) ? 'no email' : r.opt_out ? 'opted out' : 'no longer due' });
          out.skipped++; continue;
        }
        try {
          await sendMail(m, to, mail.subject, mail.html);
          await admin.rpc('_books_mail_mark', { p_id: r.id, p_status: 'sent' });
          await admin.from('email_log').insert({ client_id: r.client_id, kind: `books_${r.kind}`, ref: String(r.ref), to_email: to, subject: mail.subject, status: 'sent' });
          out.sent++;
        } catch (e) {
          await admin.rpc('_books_mail_mark', { p_id: r.id, p_status: 'retry', p_error: (e as Error).message });
          out.failed++;
        }
      }
      return reply({ ok: true, ...out });
    }

    // ── Signed in (V98): any user — confirm-email link again (optionally to a corrected email); delete my Books account ──
    if (action === 'verify_resend' || action === 'books_delete_me') {
      const jwtU = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
      const { data: meU } = await admin.auth.getUser(jwtU);
      if (!meU?.user) return reply({ error: 'Please sign in again.' });
      const uid = meU.user.id;
      const m = await mailCfg(admin);

      if (action === 'verify_resend') {
        if (!mailReady(m)) return reply({ error: 'Email is not set up yet. Please try again later.' });
        const newEmail = String(body?.email ?? '').trim().toLowerCase();
        if (newEmail && newEmail !== String(meU.user.email ?? '').toLowerCase()) {
          const { error: e1 } = await admin.rpc('_books_email_fix', { p_user: uid, p_email: newEmail });
          if (e1) return reply({ error: e1.message });
          const { error: e2 } = await admin.auth.admin.updateUserById(uid, { email: newEmail, email_confirm: true });
          if (e2) {
            await admin.rpc('_books_email_fix', { p_user: uid, p_email: meU.user.email });   // put it back
            return reply({ error: /already|registered|exists/i.test(e2.message) ? 'Another account already uses this email.' : e2.message });
          }
        }
        const { data: vt, error } = await admin.rpc('_email_verify_new', { p_user: uid, p_force: false });
        if (error) return reply({ error: /function/i.test(error.message) ? 'Run the V98 script in Supabase first.' : error.message });
        const err = await mailAndLog(admin, m, { to: vt.email, subject: 'Confirm your email — TaxMate Books', html: verifyEmailHtml(m, vt.name, vt.token, false), kind: 'books_verify', ref: String(vt.token) });
        if (err) return reply({ error: 'The email could not be sent right now. Please try again later.' });
        return reply({ ok: true, email: vt.email });
      }

      // books_delete_me: password again + type DELETE; only Books-only users (the database checks)
      if (String(body?.confirm ?? '') !== 'DELETE') return reply({ error: 'Type DELETE to confirm.' });
      const asUser = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
        global: { headers: { Authorization: `Bearer ${jwtU}` } }, auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: step } = await asUser.rpc('my_second_step_ok');
      if (step !== true) return reply({ error: 'Please sign in again with your PIN or 6-digit code.' });
      const check = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error: pwErr } = await check.auth.signInWithPassword({ email: meU.user.email!, password: String(body?.password ?? '') });
      if (pwErr) return reply({ error: 'The password is not correct.' });
      const { data: cl } = await admin.from('clients').select('id').eq('profile_id', uid).maybeSingle();
      const { data: gone, error: dErr } = await admin.rpc('_books_delete_account', { p_user: uid });
      if (dErr) return reply({ error: /function/i.test(dErr.message) ? 'Run the V98 script in Supabase first.' : dErr.message });
      // files the person uploaded in Invoices (logo, bills)
      if (cl?.id) {
        try {
          const bucket = admin.storage.from('vat-files');
          const walk = async (prefix: string, depth: number): Promise<string[]> => {
            const { data: items } = await bucket.list(prefix, { limit: 1000 });
            let out: string[] = [];
            for (const it of items ?? []) {
              const path = `${prefix}/${it.name}`;
              if (it.id) out.push(path); else if (depth < 4) out = out.concat(await walk(path, depth + 1));
            }
            return out;
          };
          const files = await walk(cl.id, 0);
          for (let i = 0; i < files.length; i += 100) await bucket.remove(files.slice(i, i + 100));
        } catch { /* best effort */ }
      }
      const { error: uErr } = await admin.auth.admin.deleteUser(uid);
      if (mailReady(m) && gone?.email) {
        await mailAndLog(admin, m, { to: gone.email, subject: 'Your TaxMate Books account was deleted', kind: 'books_deleted', ref: uid,
          html: layout(m.firm, 'Your account was deleted', `<p>Hi ${esc(firstName(gone.name))},</p><p>As you asked, your TaxMate Books account and your records were deleted. We keep only the invoices you paid to TaxMate, as the law requires.</p><p>Thank you for using TaxMate Books. You are always welcome back.</p>`) });
      }
      return reply({ ok: true, login_removed: !uErr });
    }

    // ── Everything below: caller must be a signed-in admin ──
    const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: caller } = await admin.auth.getUser(jwt);
    if (!caller?.user) return reply({ error: 'Please sign in again.' });
    const { data: me } = await admin.from('profiles').select('*').eq('id', caller.user.id).single();
    if (me?.role !== 'admin') return reply({ error: 'Admins only.' });
    // V70: staff (limited admins) cannot change anyone's access or delete logins
    const isOwner = me?.staff_level !== 'staff';
    // Two-step login: an admin with an authenticator app or login PIN must have completed that step
    // (the database decides: my_second_step_ok() runs as the caller)
    const asCaller = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: stepOk } = await asCaller.rpc('my_second_step_ok');
    if (stepOk !== true) return reply({ error: 'Please sign in again with your PIN or 6-digit code.' });
    const myId = caller.user.id;

    if (action === 'list_users') {
      const { data: list, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (error) return reply({ error: error.message });
      const [{ data: profiles }, { data: clients }] = await Promise.all([
        admin.from('profiles').select('*'),
        admin.from('clients').select('id, full_name, tin, mobile, profile_id').not('profile_id', 'is', null),
      ]);
      const users = list.users.map((u) => {
        const p = profiles?.find((x) => x.id === u.id);
        const c = clients?.find((x) => x.profile_id === u.id);
        return {
          id: u.id, email: u.email, role: p?.role ?? 'client', full_name: p?.full_name ?? '', staff: p?.staff_level === 'staff',
          created_at: u.created_at, last_sign_in_at: u.last_sign_in_at ?? null,
          client_id: c?.id ?? null, client_name: c?.full_name ?? null, client_tin: c?.tin ?? null, client_mobile: c?.mobile ?? null,
          is_me: u.id === myId,
        };
      });
      return reply({ ok: true, users });
    }

    // ── V86: client login with a one-time password (any admin, like sending an invite) ──
    if (action === 'create_temp_login' || action === 'reset_temp_password') {
      const { client_id } = body;
      if (!UUID_RE.test(client_id ?? '')) return reply({ error: 'Invalid request.' });
      const { error: colErr } = await admin.from('profiles').select('temp_password_at').limit(1);
      if (colErr) return reply({ error: 'Run the V86 script (temporary password) in Supabase first.' });
      const { data: c } = await admin.from('clients').select('id, full_name, email, profile_id').eq('id', client_id).maybeSingle();
      if (!c) return reply({ error: 'Client not found.' });
      const password = tempPassword();
      const now = new Date().toISOString();

      if (action === 'create_temp_login') {
        if (c.profile_id) return reply({ error: 'This client already has a portal login — send a new one-time password instead.' });
        const email = String(c.email ?? '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Add the client's email first (Edit → Email). It becomes their sign-in name." });
        const { data: created, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: c.full_name ?? email } });
        if (error || !created?.user) {
          const exists = /already|registered|exists/i.test(error?.message ?? '');
          return reply({ error: exists ? 'A login with this email already exists. Link it in Settings → Users, or use a different email.' : (error?.message ?? 'Could not create the login.') });
        }
        const uid = created.user.id;
        await admin.from('profiles').update({ full_name: c.full_name ?? email, temp_password_at: now }).eq('id', uid);
        await admin.from('clients').update({ profile_id: uid }).eq('id', c.id);
        await admin.from('portal_invites').update({ revoked_at: now }).eq('client_id', c.id).is('accepted_at', null).is('revoked_at', null);
        await admin.from('portal_invites').insert({ email, full_name: c.full_name, client_id: c.id, role: 'client', created_by: myId, accepted_at: now, accepted_user_id: uid, method: 'temp_password' });
        return reply({ ok: true, email, password });
      }

      // reset_temp_password: only for a client login (never an admin's)
      if (!c.profile_id) return reply({ error: 'This client has no portal login yet — invite them first.' });
      const { data: prof } = await admin.from('profiles').select('role').eq('id', c.profile_id).maybeSingle();
      if (prof?.role !== 'client') return reply({ error: 'This login is not a client login.' });
      const { data: u, error } = await admin.auth.admin.updateUserById(c.profile_id, { password });
      if (error) return reply({ error: error.message });
      await admin.from('profiles').update({ temp_password_at: now }).eq('id', c.profile_id);
      await admin.from('password_resets').update({ used_at: now }).eq('user_id', c.profile_id).is('used_at', null);
      return reply({ ok: true, email: u.user?.email, password });
    }

    if ((action === 'set_role' || action === 'delete_user') && !isOwner) return reply({ error: 'Only a full admin can change access or remove logins.' });

    if (action === 'set_role') {
      const { user_id, role } = body;
      if (!UUID_RE.test(user_id ?? '') || !['admin', 'client'].includes(role)) return reply({ error: 'Invalid request.' });
      if (user_id === myId) return reply({ error: 'You cannot change your own role.' });
      const { error } = await admin.from('profiles').update({ role }).eq('id', user_id);
      return reply(error ? { error: error.message } : { ok: true });
    }

    if (action === 'delete_user') {
      const { user_id } = body;
      if (!UUID_RE.test(user_id ?? '')) return reply({ error: 'Invalid request.' });
      if (user_id === myId) return reply({ error: 'You cannot remove your own login.' });
      await admin.from('clients').update({ profile_id: null }).eq('profile_id', user_id);
      const { error } = await admin.auth.admin.deleteUser(user_id);
      return reply(error ? { error: error.message } : { ok: true });
    }

    return reply({ error: 'Unknown action.' });
  } catch (e) {
    return reply({ error: (e as Error).message ?? 'Unexpected error' });
  }
});

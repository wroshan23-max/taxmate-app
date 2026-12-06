// V98 — account self-service: forgot password by email, confirm email, delete my Books account
import { supabase } from './supabase';

const NEED = 'Run the V98 script (accounts & emails) in Supabase first.';
const errMsg = (e) => (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');

async function portal(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke('portal-admin', { body: { action, ...payload } });
  if (error) throw new Error('The service is not reachable right now. Please try again in a minute.');
  if (data?.error === 'Unknown action.') throw new Error('This opens after the next TaxMate update (portal-admin V98). Please WhatsApp TaxMate for now.');
  if (data?.error) { const e = new Error(data.error); e.whatsapp = !!data.whatsapp; throw e; }
  return data;
}

/** "Forgot password?" — always the same answer, whether or not the email has an account */
export const forgotPassword = (email) => portal('self_reset', { email: String(email || '').trim() });
/** a new "Confirm my email" link; pass an email to correct a wrong sign-up email first */
export const resendVerify = (email) => portal('verify_resend', email ? { email: String(email).trim() } : {});
/** delete my TaxMate Books account (Books-only users) — password again + the word DELETE */
export const deleteMyAccount = (password) => portal('books_delete_me', { password, confirm: 'DELETE' });

export async function verifyEmail(token) {
  const { data, error } = await supabase.rpc('verify_my_email', { p_token: token });
  if (error) throw new Error(/function .* does not exist|schema cache|PGRST202/i.test(`${error.code} ${error.message}`) ? NEED : errMsg(error));
  return data || { status: 'missing' };
}

/** { email, verified, need_verify, books_only, can_delete, why_not, family_members, pending_invoices } — null before V98 */
export async function accountStatus() {
  const { data, error } = await supabase.rpc('my_account_status');
  if (error) return null;
  return data;
}

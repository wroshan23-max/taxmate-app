// V95 — TaxMate Books: family members (Admin = the owner; members record in the accounts the Admin chooses)
import { supabase } from './supabase';

const errMsg = (e) => (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');
const rpc = async (fn, args) => {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(/function .* does not exist|schema cache|PGRST202/i.test(`${error.code} ${error.message}`) ? 'Run the V95 script (Books family) in Supabase first.' : errMsg(error));
  return data;
};
const fn = async (action, p) => {
  const { data, error } = await supabase.functions.invoke('portal-admin', { body: { action, p } });
  if (error) throw new Error('The TaxMate service is not reachable right now. Please try again.');
  if (data?.error === 'Unknown action.') throw new Error('This opens soon — deploy the V95 portal-admin function first.');
  if (data?.error) throw new Error(data.error);
  return data;
};

export const ROLES = {
  member: { en: 'Member', si: 'සාමාජික', emoji: '✍️', about: 'Records income and expenses in the accounts you choose' },
  viewer: { en: 'Viewer', si: 'බලන්න පමණයි', emoji: '👀', about: 'Sees the accounts you choose — cannot add anything' },
};
export const RELATIONS = ['Wife', 'Husband', 'Son', 'Daughter', 'Mother', 'Father', 'Brother', 'Sister', 'Other'];
export const MEMBER_COLORS = ['#257de0', '#f47230', '#00b894', '#a855f7', '#e11d48', '#0ea5e9'];

export async function loadFamily(owner = null) {
  const { data, error } = await supabase.rpc('books_family', owner ? { p_owner: owner } : {});
  if (error) return null;   // before the V95 script, or not in this family
  return data;
}
export async function myFamilies() {
  const { data, error } = await supabase.rpc('my_books_families');
  return error ? [] : data || [];
}
export const inviteMember = (m) => rpc('books_family_invite', { p_name: m.name, p_relation: m.relation || '', p_role: m.role, p_accounts: m.account_ids || [], p_see_all: m.see_all !== false, p_limit: Number(m.monthly_limit) || 0 });
export const updateMember = (m, newLink = false) => rpc('books_family_update', { p_member: m.id, p_name: m.name, p_relation: m.relation || '', p_role: m.role, p_accounts: m.account_ids || [], p_see_all: m.see_all !== false, p_limit: Number(m.monthly_limit) || 0, p_new_link: newLink });
export const removeMember = (id) => rpc('books_family_remove', { p_member: id });
export const inviteInfo = (token) => rpc('books_invite_info', { p_token: token });
export const acceptInvite = (token) => rpc('books_accept_invite', { p_token: token });
export const joinAsNew = (p) => fn('books_join', p);
export const createMemberLogin = (p) => fn('books_family_login', p);
export const inviteLink = (token) => `${window.location.origin}/books/join/${token}`;

/** user id → { name, color, role } — the owner (created_by empty = older entries) is the Admin */
export function peopleOf(fam) {
  if (!fam) return null;
  const map = { owner: { name: fam.owner?.name || 'Admin', color: MEMBER_COLORS[0], role: 'admin' } };
  if (fam.owner?.user_id) map[fam.owner.user_id] = map.owner;
  (fam.members || []).filter((m) => m.user_id).forEach((m, i) => { map[m.user_id] = { name: m.name, color: MEMBER_COLORS[(i + 1) % MEMBER_COLORS.length], role: m.role }; });
  return map;
}
export const whoOf = (people, e) => (people ? people[e.created_by] || people.owner : null);

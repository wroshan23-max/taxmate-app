import { useState } from 'react';
import toast from 'react-hot-toast';
import { Smartphone, Download, X, Share, PlusSquare, MoreVertical, Copy, ExternalLink } from 'lucide-react';
import { useInstallPrompt } from '../lib/pwa';

const dismissedAt = (key) => { try { return Number(localStorage.getItem(key) || 0); } catch { return 0; } };

/**
 * "Install TaxMate on your phone"
 *  • Android / desktop Chrome: one tap (the browser's install prompt)
 *  • iPhone: Share → Add to Home Screen
 *  • Android before the prompt is ready: ⋮ → Install app / Add to Home screen
 *  • Facebook / Instagram / TikTok in-app browser: open in Chrome or Safari first (copy the link)
 * V94.2: title / subtitle / storageKey; always = ignore "not now" (e.g. just after signing up); light = white card
 */
export default function InstallAppCard({ title = 'Get the TaxMate app', subtitle = 'Open your tax portal in one tap from your home screen · phone එකට app එක දාගන්න',
  storageKey = 'tm_install_dismissed', always = false, light = false, onDone }) {
  const { canInstall, ios, android, inApp, installed, install } = useInstallPrompt();
  const [hidden, setHidden] = useState(() => !always && Date.now() - dismissedAt(storageKey) < 14 * 864e5);
  const [howto, setHowto] = useState(false);
  const mode = canInstall ? 'prompt' : inApp ? 'inapp' : ios ? 'ios' : android ? 'android' : null;
  if (installed || hidden || !mode) return null;
  const dismiss = () => { try { localStorage.setItem(storageKey, String(Date.now())); } catch { /* private mode */ } setHidden(true); onDone?.(); };
  // a page opened in another browser is not signed in yet → copy the portal link (it asks to sign in, then opens it)
  const copyLink = () => {
    const path = window.location.pathname.startsWith('/client') ? window.location.pathname : '/client/books';
    navigator.clipboard?.writeText(window.location.origin + path).then(() => toast.success('Link copied — paste it in Chrome / Safari and sign in'), () => {});
  };
  const press = async () => {
    if (mode === 'prompt') { if (await install()) { toast.success('Installed! Open TaxMate from your home screen 🎉'); dismiss(); } }
    else setHowto((h) => !h);
  };
  const steps = {
    ios: [<>Tap <Share size={12} className="inline" /> <b>Share</b> at the bottom of Safari</>, <>Choose <PlusSquare size={12} className="inline" /> <b>Add to Home Screen</b> → <b>Add</b></>],
    android: [<>Tap <MoreVertical size={12} className="inline" /> (top right of Chrome)</>, <>Choose <b>Install app</b> or <b>Add to Home screen</b></>],
    inapp: [<>This page is open inside Facebook / Instagram — apps can’t be installed from here</>, <>Tap <MoreVertical size={12} className="inline" /> or <b>…</b> → <b>Open in browser</b> (Chrome / Safari), then install · නැත්නම් link එක copy කරලා Chrome එකේ open කරන්න</>],
  }[mode];
  const c = light
    ? { box: 'bg-white border border-indigo-100 text-gray-800', sub: 'text-gray-500', step: 'text-gray-700', x: 'text-gray-400 hover:text-gray-700' }
    : { box: 'bg-gradient-to-r from-primary-700 to-indigo-800 text-white shadow-lg', sub: 'text-primary-200', step: 'text-primary-100', x: 'text-primary-200 hover:text-white' };

  return (
    <div className={`relative overflow-hidden rounded-2xl p-4 ${c.box}`}>
      {!light && <div className="absolute -right-6 -bottom-8 h-32 w-32 rounded-full bg-gold-500/20 blur-2xl" />}
      <div className="relative flex items-center gap-3">
        <img src="/icons/icon-192.png" alt="" className="h-12 w-12 flex-shrink-0 rounded-xl bg-white p-1 shadow-sm" />
        <div className="min-w-0 flex-1">
          <div className="font-bold leading-tight">{title}</div>
          <div className={`mt-0.5 text-xs ${c.sub}`}>{subtitle}</div>
        </div>
        <button type="button" onClick={press}
          className="flex flex-shrink-0 items-center gap-1.5 rounded-xl bg-gold-500 px-3 py-2 text-sm font-bold text-primary-900 hover:brightness-95">
          {mode === 'prompt' ? <><Download size={15} /> Install</> : mode === 'inapp' ? <><ExternalLink size={15} /> How?</> : <><Smartphone size={15} /> How?</>}
        </button>
        <button type="button" onClick={dismiss} className={`p-1 ${c.x}`} title="Not now" aria-label="Not now"><X size={15} /></button>
      </div>
      {howto && (
        <ol className={`relative mt-3 space-y-1 rounded-xl p-2.5 text-xs ${light ? 'bg-indigo-50/70' : 'bg-white/10'} ${c.step}`}>{steps.map((x, i) => <li key={i} className="flex items-start gap-1.5"><b>{i + 1}.</b><span>{x}</span></li>)}</ol>
      )}
      {howto && mode === 'inapp' && (
        <button type="button" onClick={copyLink} className={`relative mt-2 inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold ${light ? 'bg-indigo-50 text-indigo-800' : 'bg-white/15 text-white'}`}><Copy size={12} /> Copy link</button>
      )}
    </div>
  );
}

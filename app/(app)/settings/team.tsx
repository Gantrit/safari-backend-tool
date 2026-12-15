'use client';

import { useActionState, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { dict, type Lang } from '@/lib/i18n';
import { DEFAULT_PAGES, PAGES, allowedPages, type PageKey, type TeamRole } from '@/lib/access';
import { inviteMember, removeMember, resendInvite, setCreatorArchived, setMemberActive, setMemberPassword, updateMember, type ActionResult } from './actions';

export type Row = { email: string; name: string | null; username: string | null; role: TeamRole; active: boolean; pages: string[] | null; invitedAt: string | null; invitedBy: string | null };

type L = ReturnType<typeof dict>['settings'];

function message(L: L, r: ActionResult) {
  if (!r) return '';
  const e = r.email ?? '';
  switch (r.code) {
    case 'invited': return L.results.invited(e);
    case 'existing': return L.results.existing(e);
    case 'added': return `${L.results.added(e)}${r.detail ? ` (${r.detail})` : ''}`;
    case 'reactivated': return L.results.reactivated(e);
    case 'linkSent': return L.results.linkSent(e);
    case 'created': return L.results.created(e);
    case 'existingKept': return L.results.existingKept(e);
    case 'pwSet': return L.results.pwSet(e);
    case 'pwCreated': return L.results.pwCreated(e);
    case 'saved': return L.saved;
    case 'failed': return `${L.results.failed} ${r.detail ?? ''}`;
    default: return L.results[r.code];
  }
}

function RolePicker({ L, value, onChange, disabled, name }: { L: L; value: TeamRole; onChange: (r: TeamRole) => void; disabled?: boolean; name: string }) {
  return <div className="segmented" role="radiogroup" aria-label={L.role}>
    {(['chatter', 'admin'] as TeamRole[]).map(r => <label key={r} className="seg-option" title={L.roleHints[r]}>
      <input type="radio" name={name} value={r} checked={value === r} disabled={disabled} onChange={() => onChange(r)} />{L.roles[r]}
    </label>)}
  </div>;
}

function PagePicker({ L, role, value, onChange, idPrefix }: { L: L; role: TeamRole; value: PageKey[]; onChange: (p: PageKey[]) => void; idPrefix: string }) {
  if (role === 'admin') return <span className="muted small">{L.allPages}</span>;
  return <div className="page-picks">
    {PAGES.map(p => <label key={p} className="check" htmlFor={`${idPrefix}-${p}`}>
      <input id={`${idPrefix}-${p}`} type="checkbox" name="pages" value={p} checked={value.includes(p)}
        onChange={e => onChange(e.target.checked ? PAGES.filter(x => x === p || value.includes(x)) : value.filter(x => x !== p))} />
      {L.pageNames[p]}
    </label>)}
  </div>;
}

export function InviteForm({ lang }: { lang: Lang }) {
  const L = dict(lang).settings;
  const [role, setRole] = useState<TeamRole>('chatter');
  const [pages, setPages] = useState<PageKey[]>(DEFAULT_PAGES.chatter);
  // Felder kontrolliert: React setzt Formulare nach jeder Aktion zurück; bei Fehlern bleiben die Eingaben stehen.
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [state, action, pending] = useActionState(async (prev: ActionResult, form: FormData) => {
    const r = await inviteMember(prev, form);
    if (r?.ok) { setEmail(''); setName(''); setUsername(''); setPassword(''); }
    return r;
  }, null);
  return <form action={action} className="invite-form" aria-label={L.invite}>
    <div className="invite-fields">
      <label>{L.email}<input name="email" type="email" required autoComplete="off" placeholder="name@example.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
      <label>{L.name}<input name="name" type="text" maxLength={80} autoComplete="off" placeholder="JC" value={name} onChange={e => setName(e.target.value)} /></label>
      <label>{L.username}<input name="username" type="text" maxLength={32} autoComplete="off" autoCapitalize="none" placeholder="jc" value={username} onChange={e => setUsername(e.target.value)} /></label>
      <label>{L.startPassword}<input name="password" type="text" maxLength={72} autoComplete="new-password" placeholder={L.startPasswordHint} value={password} onChange={e => setPassword(e.target.value)} /></label>
    </div>
    <div className="invite-fields">
      <div className="field"><span>{L.role}</span><RolePicker L={L} value={role} onChange={setRole} name="role" /><span className="muted small">{L.roleHints[role]}</span></div>
      <div className="field"><span>{L.pages}</span><PagePicker L={L} role={role} value={pages} onChange={setPages} idPrefix="invite" /></div>
    </div>
    <div className="invite-actions">
      <button className="btn primary" disabled={pending}>{pending ? L.sending : password ? L.createAccount : L.sendInvite}</button>
      {state && <span role="status" className={`small ${state.ok ? 'ok-text' : 'err-text'}`}>{message(L, state)}</span>}
    </div>
  </form>;
}

export function MemberRow({ row, self, lang }: { row: Row; self: boolean; lang: Lang }) {
  const L = dict(lang).settings;
  const router = useRouter();
  const [role, setRole] = useState<TeamRole>(row.role);
  const [pages, setPages] = useState<PageKey[]>(allowedPages(row));
  const [name, setName] = useState(row.name ?? '');
  const [username, setUsername] = useState(row.username ?? '');
  const [pwOpen, setPwOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [result, setResult] = useState<ActionResult>(null);
  const [confirm, setConfirm] = useState(false);
  const [pending, start] = useTransition();
  const initialPages = allowedPages(row);
  const dirty = role !== row.role || name !== (row.name ?? '') || username !== (row.username ?? '') || (role === 'chatter' && (pages.length !== initialPages.length || pages.some(p => !initialPages.includes(p))));
  const run = (fn: () => Promise<ActionResult>) => start(async () => {
    const r = await fn();
    setResult(r);
    if (r?.ok) { setConfirm(false); setPwOpen(false); setPw(''); router.refresh(); }
  });
  const id = row.email.replace(/[^a-z0-9]/gi, '-');

  return <tr className={row.active ? undefined : 'revoked'} data-email={row.email}>
    <td>
      <input className="name-input" aria-label={`${L.name} ${row.email}`} value={name} placeholder={L.name} maxLength={80} onChange={e => setName(e.target.value)} />
      <input className="name-input" aria-label={`${L.username} ${row.email}`} value={username} placeholder={L.username} maxLength={32} autoCapitalize="none" onChange={e => setUsername(e.target.value)} />
      <div className="muted small">{row.email}{self && <> · <strong>{L.you}</strong></>}</div>
    </td>
    <td><RolePicker L={L} value={role} onChange={r => { setRole(r); if (r === 'chatter' && pages.length === 0) setPages(DEFAULT_PAGES.chatter); }} disabled={self} name={`role-${id}`} /></td>
    <td><PagePicker L={L} role={role} value={pages} onChange={setPages} idPrefix={id} /></td>
    <td><span className={`pill ${row.active ? 'replied' : 'unseen'}`}>{row.active ? L.active : L.revoked}</span></td>
    <td className="row-actions"><div>
      {dirty && <button type="button" className="btn primary small" disabled={pending} onClick={() => run(() => updateMember(row.email, role, pages, name, username))}>{pending ? L.saving : L.save}</button>}
      {row.active && (pwOpen
        ? <span className="set-pw">
          <input type="text" aria-label={`${L.newPassword} ${row.email}`} placeholder={L.newPassword} value={pw} maxLength={72} autoComplete="new-password" onChange={e => setPw(e.target.value)} />
          <button type="button" className="btn primary small" disabled={pending || !pw} onClick={() => run(() => setMemberPassword(row.email, pw))}>{L.savePassword}</button>
          <button type="button" className="link-btn small" onClick={() => { setPwOpen(false); setPw(''); }}>{L.cancel}</button>
        </span>
        : <button type="button" className="btn small" disabled={pending} onClick={() => setPwOpen(true)}>{L.setPassword}</button>)}
      {!self && (row.active
        ? <button type="button" className="btn small" disabled={pending} onClick={() => run(() => setMemberActive(row.email, false))}>{L.revoke}</button>
        : <button type="button" className="btn small" disabled={pending} onClick={() => run(() => setMemberActive(row.email, true))}>{L.restore}</button>)}
      {!self && row.active && <button type="button" className="link-btn small" disabled={pending} onClick={() => run(() => resendInvite(row.email))}>{L.resend}</button>}
      {!self && (confirm
        ? <span className="confirm"><span className="small">{L.confirmRemove}</span>
          <button type="button" className="btn small danger" disabled={pending} onClick={() => run(() => removeMember(row.email))}>{L.yesRemove}</button>
          <button type="button" className="link-btn small" onClick={() => setConfirm(false)}>{L.cancel}</button></span>
        : <button type="button" className="link-btn small danger-text" onClick={() => setConfirm(true)}>{L.remove}</button>)}
      {result && <div role="status" className={`small ${result.ok ? 'ok-text' : 'err-text'}`}>{message(L, result)}</div>}
    </div></td>
  </tr>;
}

export type CreatorRow = { om_account_id: number; label: string; username: string | null; archived: boolean; active: boolean };

/** Creator ein-/ausblenden (z. B. Alanna raus). Ausgeblendete Creator fehlen in allen Filtern, ihre Daten bleiben. */
export function CreatorToggle({ creator, lang }: { creator: CreatorRow; lang: Lang }) {
  const L = dict(lang).settings;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<ActionResult>(null);
  return <li className={creator.archived ? 'archived' : undefined} data-creator={creator.om_account_id}>
    <span><strong>{creator.label}</strong>{creator.username && <span className="muted small"> @{creator.username}</span>}
      {' '}<span className={`pill ${creator.archived ? 'unseen' : creator.active ? 'replied' : 'seen'}`}>{creator.archived ? L.creatorHidden : creator.active ? L.creatorShown : L.creatorNotInOm}</span></span>
    <span>
      <button type="button" className="btn small" disabled={pending} onClick={() => start(async () => { const r = await setCreatorArchived(creator.om_account_id, !creator.archived); setResult(r); if (r?.ok) router.refresh(); })}>
        {creator.archived ? L.showCreator : L.hideCreator}
      </button>
      {result && !result.ok && <span role="status" className="small err-text"> {message(L, result)}</span>}
    </span>
  </li>;
}

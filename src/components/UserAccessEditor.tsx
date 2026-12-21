import { fixedPolicy } from '../lib/permissionGrantEditor';
import { useMemo, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { updateUserPermissions, getUser, type User, type Branch, type Role, type Permission } from '../lib/api';
import { accessBody, branchIds, canAssign, choice, explain, keyLock, lockReason, sameIds, scopeOptions, sourcesKnown, verifySaved, type Changes, type Choice } from '../lib/userAccess';

type Props = {
  target: User;
  roles: Role[];
  branches: Branch[];
  permissions: Permission[];
  onBusy: (busy: boolean) => void;
  onUser: (saved: User, confirmed: boolean) => void;
};

const field = 'block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white disabled:bg-slate-100';
const choices: Choice[] = ['Inherit', 'Allow', 'Deny'];

export function UserAccessEditor(props: Props) {
  const { target, roles, branches, permissions: catalog, onBusy, onUser } = props;
  const defaults: Record<string,string> = {'machines.create':'machines.manage','machines.update':'machines.manage','customers.update':'customers.create'};
  const permissions = useMemo(() => {
    const rows = catalog.filter(p => !fixedPolicy(p.name));
    for (const [name,description] of Object.entries({'machines.create':'Create machines','machines.update':'Edit machines','customers.update':'Edit customers'})) {
      const parent = catalog.find(p => p.name === defaults[name] && p.isActive !== false);
      if (parent && !catalog.some(p => p.name === name)) rows.push({...parent,name,description,action:name.split('.')[1],_id:'action-'+name});
    }
    return rows;
  }, [catalog]);
  const { user: actor } = useAuth();
  const lock = lockReason(actor, target);
  const recovery = target.scopeMissing === true;
  const [edits, setEdits] = useState<Changes>(new Map());
  const [query, setQuery] = useState('');
  const [overrides, setOverrides] = useState(false);
  const [role, setRole] = useState(target.role._id);
  const [ids, setIds] = useState(branchIds(target));
  const [all, setAll] = useState(Array.isArray(target.branches) && !ids.length);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const active = useRef(false);
  const scoped = scopeOptions(actor, branches).filter(b => !recovery || (b.isActive === true && b._id?.trim()));
  const unrestricted = actor?.isSuperAdmin || actor?.branches?.length === 0;
  const assigned = roles.filter(r => canAssign(actor, r, target) && r._id !== target.role._id);
  const roleName = assigned.find(r => r._id === role)?.name;
  const scope = all ? [] : ids;
  const scopeChanged = !sameIds(branchIds(target), scope);
  const roleChanged = role !== target.role._id;
  const permitted = permissions.filter(p => p.isActive !== false);
  const outOfScope = !all && !ids.length || (scopeChanged && (all ? !unrestricted : ids.some(id => !scoped.some(b => b._id === id))));
  const needsBranch = !scope.length && !['admin', 'manager', 'rep', 'technician'].includes((roleName || target.role.name).trim().toLowerCase())
    && (scopeChanged || roleChanged || Array.from(edits).some(([key, value]) => value === 'Allow' || choice(target, key) === 'Deny'));
  const invalid = (recovery && (!scope.length || roleChanged || edits.size > 0 || new Set(scope).size !== scope.length))
    || needsBranch || outOfScope || (roleChanged && !roleName) || Array.from(edits.keys()).some(name =>
    !!keyLock(actor, name) || !permitted.some(p => p.name === name));
  const changed = edits.size || roleChanged || scopeChanged;
  const ready = changed && !invalid && !lock && !busy && !failure && reason.trim().length >= 5 && reason.length <= 500;
  const disabled = !!lock || busy || !!failure;
  const summary = (keys: string[]) => keys.length
    ? keys.map(id => branches.find(b => b._id === id)?.name || 'Unavailable branch').join(', ')
    : 'All branches (unrestricted)';
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return permissions.filter(p => p.isActive !== false &&
      (!overrides || edits.has(p.name) || choice(target, p.name) !== 'Inherit') &&
      [p.name, p.description, p.category, p.resource].some(v => v?.toLowerCase().includes(needle)))
      .sort((a, b) => (a.category || a.resource || '').localeCompare(b.category || b.resource || '') || a.name.localeCompare(b.name));
  }, [query, overrides, permissions, target, edits]);

  const groups = new Map<string, Permission[]>();
  for (const p of rows) {
    const name = p.category || p.resource || 'Other';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(p);
  }
  const selectedRole = roleChanged ? assigned.find(r => r._id === role) : target.role;
  const inherited = roleChanged ? assigned.find(r => r._id === role)?.permissions : target.rolePermissions;
  const stateOf = (key: string) => edits.get(key) || choice(target, key);
  function granted(key: string): boolean {
    const item = permitted.find(p => p.name.toLowerCase() === key.toLowerCase());
    const state = stateOf(item?.name || key);
    return state === 'Allow' || (state === 'Inherit' && (!!inherited?.some(k => k.trim().toLowerCase() === key.toLowerCase()) || (!!defaults[key] && granted(defaults[key]))));
  }
  function protectedCreation(key: string) {
    return selectedRole?.name.trim().toLowerCase() === 'technician' && ['customers.create','machines.manage','machines.create','machines.update'].includes(key.toLowerCase());
  }
  const newCreation = permitted.some(p => protectedCreation(p.name) && granted(p.name) &&
    (roleChanged || edits.has(p.name)));
  function effective(key: string): [boolean | null, string] {
    const k = key.toLowerCase();
    if (!target.isActive || selectedRole?.isActive === false) return [false, 'Inactive'];
    if (target.isSuperAdmin || /^super[ _]?admin$/i.test(target.role.name.trim())) return [true, 'Super Admin'];
    if (!sourcesKnown(target) || !inherited || !selectedRole) return [null, 'Unknown'];
    const tech = selectedRole.name.trim().toLowerCase() === 'technician';
    if (['machines.create','machines.update'].includes(k) && tech) return [false, 'Technician cannot create or edit'];
    if (k === 'customers.create' && tech) return [false, 'Technician creation restricted'];
    if (['jobs.read','machines.read'].includes(k)) return stateOf(key)==='Deny' ? [false,'List and details denied'] : [true,'Signed-in access within scope'];
    if (k === 'machines.verifyreadings' && stateOf(key) !== 'Deny') return [true, 'Temporary QR access'];
    if (k === 'sales_requests.read' && stateOf(key) !== 'Deny' && !granted(key) &&
      ['create','update','submit','view_all','review'].some(a => granted('sales_requests.' + a))) return [true, 'Via related permission'];
    return [granted(key), ''];
  }
  function change(items: Permission[], option: Choice) {
    if (disabled || recovery) return;
    const next = new Map(edits);
    for (const item of items) {
      if (keyLock(actor, item.name) || (protectedCreation(item.name) &&
        (option === 'Allow' || (option === 'Inherit' && inherited?.some(k => k.toLowerCase() === item.name.toLowerCase()))))) continue;
      if (option === choice(target, item.name)) next.delete(item.name);
      else next.set(item.name, option);
    }
    setEdits(next);
  }
  function bulk(items: Permission[], label: string) {
    const editable = items.filter(p => !keyLock(actor, p.name));
    if (!editable.length || recovery || lock) return null;
    return <div className="flex flex-wrap items-center gap-2 text-xs">
      <span>{editable.length} editable{query || overrides ? ' in results' : ''}</span>
      {choices.map(c => <button type="button" key={c} disabled={disabled}
        aria-label={label + ' ' + c + ' all shown'} onClick={() => change(editable,c)}
        className="rounded-md border bg-white px-3 py-2 font-semibold text-sky-900 hover:bg-sky-50 disabled:opacity-50">
        {c === 'Inherit' ? 'Reset to inherited' : c + ' all'}
      </button>)}
    </div>;
  }


  function reset() {
    setEdits(new Map()); setReason(''); setRole(target.role._id);
    setIds(branchIds(target)); setAll(Array.isArray(target.branches) && !branchIds(target).length);
  }

  async function run(save: boolean) {
    if (active.current || (save && (!ready || newCreation))) return;
    active.current = true;
    onBusy(true);
    setBusy(true);
    try {
      if (save) {
        const body = accessBody(target, edits, role, scope, reason);
        const { user } = await updateUserPermissions(target._id, body);
        verifySaved(target, user, body);
        onUser(user, true);
      } else {
        const { user } = await getUser(target._id, true);
        if (user?._id !== target._id || !sourcesKnown(user, actor?.isSuperAdmin)) throw new Error('Access details unavailable.');
        reset();
        setFailure('');
        onUser(user, false);
      }
    } catch (e: any) {
      const problem = e?.status === 409 ? 'Access changed while you were editing.' :
        e?.status === 403 ? 'You do not have permission to make this change.' :
        e?.message || 'The request failed.';
      setFailure(problem + (save ? ' Save not confirmed. Reload to check the current settings before editing again.' : ' Reload failed.'));
    } finally {
      active.current = false;
      onBusy(false);
      setBusy(false);
    }
  }

  return (
    <section id="user-access-table" aria-label="Individual access" className="scroll-mt-36 min-w-0 space-y-3 text-sm text-slate-700">
      <div>
        <h3 className="text-xl font-bold text-ars-heading">User Permissions — {target.firstName} {target.lastName}</h3>
        <p className="mt-1">Individual access · Inherit follows the role and legacy defaults. Allow and Deny change this account only.</p>
        <p className="mt-1">Effective previews the permission after saving. Branch, assignment and action rules can still limit access.</p>
      </div>
      {lock && <p role="status" className="rounded-lg bg-amber-50 p-2 text-amber-900">{lock}</p>}
      {recovery && !lock && <p role="alert" className="rounded-lg bg-amber-50 p-2 text-amber-900">
        Branch assignment is missing. Verify the correct branches with the office and select at least one. Only branches can be saved in this step.
      </p>}
      <label className="block font-semibold">Role
        <select className={field} disabled={disabled || recovery || !assigned.length} value={role} onChange={e => setRole(e.target.value)}>
          <option value={target.role._id}>{target.role.name}</option>
          {assigned.map(r => <option key={r._id} value={r._id}>{r.name}</option>)}
        </select>
      </label>
      <details open={recovery || undefined} className="rounded-lg border p-2">
        <summary className="cursor-pointer break-words font-semibold">Branches · {Array.isArray(target.branches) ? (all ? 'All branches (unrestricted)' : ids.length + ' selected') : 'Unknown'}</summary>
        <fieldset disabled={disabled} className="my-2 space-y-2">
          {!recovery && <label className="block"><input type="checkbox" checked={all} disabled={!unrestricted} onChange={e => setAll(e.target.checked)} /> All branches (unrestricted)</label>}
          {scoped.map(b => <label key={b._id} className="block break-words">
            <input type="checkbox" disabled={all} checked={ids.includes(b._id)} onChange={e =>
              setIds(e.target.checked ? [...ids, b._id] : ids.filter(id => id !== b._id))} /> {b.name}
          </label>)}
          {!scoped.length && <p>No individual branches available.</p>}
          {outOfScope && <p role="alert">Select at least one available branch or discard this change.</p>}
        </fieldset>
      </details>
      <input type="search" aria-label="Find permission" placeholder="Find a permission or category" value={query}
        className={field} onChange={e => setQuery(e.target.value)} />
      <label className="block text-xs"><input type="checkbox" checked={overrides} onChange={e => setOverrides(e.target.checked)} /> Show individual overrides and changes only</label>
      {selectedRole?.name.trim().toLowerCase() === 'technician' && <p className="text-xs text-amber-900">Technician creation of machines and customers is restricted. Bulk changes skip restricted choices.</p>}
      {changed && !lock && <div className="flex justify-end">
        <button type="button" className="rounded-lg bg-sky-900 px-4 py-2 text-white" onClick={() => document.getElementById('access-review')?.scrollIntoView({block:'center'})}>Review pending changes ↓</button>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <strong>{rows.length} of {permitted.length} permissions</strong>
        {bulk(rows,'All categories')}
      </div>
      {!rows.length && <p className="p-3">{!permitted.length ? 'No active permissions available.' : 'No matching permissions.'}</p>}
      {Array.from(groups, ([category, items]) => <section key={category} className="min-w-0 border-t py-3">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-base font-bold text-ars-heading">{category}</h4>
          {bulk(items,category)}
          {!!changed && !lock && <button type="button" className="text-xs font-semibold text-sky-800 underline" onClick={() => document.getElementById('access-review')?.scrollIntoView({block:'center'})}>Review pending changes</button>}
        </div>
        <table aria-label={category} className="w-full table-fixed text-left text-xs sm:text-sm">
          <thead><tr className="border-b text-center text-[10px] font-semibold sm:text-sm">
            <th scope="col" className="w-[32%] py-3 text-left sm:w-[42%]">Permission</th>
            {choices.map(c => <th key={c} scope="col">{c}</th>)}
            <th scope="col" className="w-[22%] break-words sm:w-[20%]">Effective</th>
          </tr></thead>
          <tbody>{items.map(p => {
            const state = stateOf(p.name);
            const restriction = keyLock(actor,p.name);
            const [yes,note] = effective(p.name);
            return <tr key={p._id} className={edits.has(p.name) ? 'border-b bg-sky-50' : 'border-b hover:bg-slate-50'}>
              <th scope="row" className="break-words py-3 pr-1 font-medium" title={p.name}>
                {p.name === 'machines.manage' ? 'Manage machines (legacy default)' : p.description || p.name}
                <span className="block text-xs font-normal text-slate-600">Saved · {defaults[p.name] && choice(target,p.name) === 'Inherit' ? 'Default from '+defaults[p.name] : explain(target,p.name)}</span>
                {p.name === 'machines.manage' && <span className="block text-xs font-normal">Default for create and edit. Also controls archive, restore and other management actions.</span>}
              </th>
              {restriction ? <td colSpan={3} className="break-words text-center text-xs">{restriction}</td> :
                choices.map(option => <td className="text-center" key={option}>
                  <label className="flex min-h-11 items-center justify-center">
                    <input type="radio" name={'access-'+target._id+'-'+p._id} disabled={disabled || recovery || (protectedCreation(p.name) &&
                        (option === 'Allow' || (option === 'Inherit' && !!inherited?.some(k => k.toLowerCase() === p.name.toLowerCase()))))}
                      aria-label={p.name+' '+option} checked={state === option} value={option}
                      className="h-4 w-4 accent-sky-800" onChange={() => change([p],option)} />
                  </label>
                </td>)}
              <td className="break-words text-center">
                <span role="img" aria-label={yes === null ? 'Unknown' : yes ? 'Yes' : 'No'}
                  className={yes ? 'text-lg font-bold text-emerald-700' : 'text-lg font-bold text-rose-700'}>
                  {yes === null ? '?' : yes ? '✓' : '✕'}
                </span>
                {note && <span className="block text-xs text-slate-600">{note}</span>}
              </td>
            </tr>;
          })}</tbody>
        </table>
      </section>)}

      {changed && !lock && <div id="access-review" className="space-y-2 rounded-lg border border-sky-200 bg-sky-50 p-3">
        <p className="font-bold">Review changes for {target.firstName} {target.lastName}</p>
        <ul className="max-h-40 space-y-1 overflow-y-auto break-words text-xs">
          {roleChanged && <li>Role · {target.role.name} → {roleName || 'Unavailable'}. Inherited permissions will change.</li>}
          {scopeChanged && <li>Branches · {recovery ? 'Missing' : summary(branchIds(target))} → {summary(scope)}</li>}
          {Array.from(edits, ([name, value]) => <li key={name}>{name} · {choice(target, name)} → {value}</li>)}
        </ul>
        {newCreation && <p role="alert">Deny technician creation permissions or restore the previous role before saving.</p>}
        {invalid && <p role="alert">{needsBranch ? 'Select at least one branch for this custom role before expanding access.' : 'Check the selected role, branches and permissions before saving.'}</p>}
        <label className="block text-xs">Reason for change (5–500 characters)
          <textarea className={field} disabled={disabled} maxLength={500} rows={2} value={reason} onChange={e => setReason(e.target.value)} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-lg bg-sky-800 px-3 py-2 font-semibold text-white disabled:opacity-50"
            disabled={!ready || newCreation} onClick={() => run(true)}>{busy ? 'Checking…' : 'Save access'}</button>
          <button type="button" className="rounded-lg border bg-white px-3 py-2" disabled={busy} onClick={reset}>Discard changes</button>
        </div>
      </div>}
      {failure && <p role="alert" className="rounded-lg bg-red-50 p-2 text-red-800">{failure}</p>}
      {(failure || !sourcesKnown(target, recovery)) && <button type="button" className="font-semibold text-sky-800 underline"
        disabled={busy} onClick={() => run(false)}>Reload access</button>}
    </section>
  );
}

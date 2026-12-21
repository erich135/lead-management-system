import { AccessWorkbook } from './AccessWorkbook';
import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getBranches, getPermissions, getRoles, getUser, getUsers, type Branch, type Permission, type Role, type User } from '../lib/api';
import { canOpenAccess, holds } from '../lib/userAccess';
import { UserAccessEditor } from './UserAccessEditor';

/** No imports, notifications, releases, invitations or unrelated System Admin controls. */
export function DelegatedAccess() {
  const { user } = useAuth();
  if (!canOpenAccess(user)) return <p role="alert">You do not have access to user permissions.</p>;
  return <Directory key={user.id} readRoles={holds(user, 'roles.read')} />;
}

function Directory({ readRoles }: { readRoles: boolean }) {
  const [catalog, setCatalog] = useState<{ branches: Branch[]; permissions: Permission[]; roles: Role[] }>();
  const [selected, setSelected] = useState<User | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [list, setList] = useState<Awaited<ReturnType<typeof getUsers>>>();
  const [failure, setFailure] = useState('');
  const [saved, setSaved] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    setFailure('');
    setCatalog(undefined);
    Promise.all([getPermissions({ isActive: true }), getBranches(), readRoles ? getRoles() : Promise.resolve({ roles: [] })])
      .then(([p, b, r]) => {
        if (current) setCatalog({ permissions: p.permissions, branches: b.branches, roles: r.roles });
      })
      .catch(e => { if (current) setFailure(e.message || 'Unable to load access settings.'); });
    return () => { current = false; };
  }, [readRoles, retry]);

  async function load(page: number, id?: string) {
    if (busy) return;
    setBusy(true); setFailure(''); setSaved(false);
    try {
      if (id) {
        const { user } = await getUser(id, true);
        if (user?._id !== id) throw new Error('Unable to verify the selected user.');
        setSelected(user);
      } else setList(await getUsers({ accessEditor: true, page, limit: 15, search: query.trim() }));
    } catch (e: any) {
      setFailure(e.message || 'Cannot load users.');
    } finally {
      setBusy(false);
    }
  }

  return <div className="mx-auto w-full min-w-0 space-y-4 rounded-xl border bg-white p-4 sm:p-6">
    <h2 className="text-lg font-bold">User access</h2>
    {failure && <p role="alert" className="text-red-800">{failure}</p>}
    {!catalog ? (failure ? <button onClick={() => setRetry(n => n + 1)}>Retry</button> : <p>Loading access settings…</p>) :
      selected ? <>
        <button disabled={busy} className="text-sky-800 underline" onClick={() => { setSelected(null); setSaved(false); }}>Back to users</button>
        <h3 className="break-words font-bold">{selected.firstName} {selected.lastName} · {selected.email}</h3>
        {saved && <p role="status" className="text-emerald-800">Access saved.</p>}
        <UserAccessEditor key={selected._id + selected.grantRevision} target={selected} {...catalog} onBusy={setBusy}
          onUser={(next, confirmed) => { setSelected(next); setSaved(confirmed); setList(undefined); }} />
      </> : <>
        <AccessWorkbook onSaved={() => setList(undefined)} />
        <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void load(1); }}>
          <input type="search" aria-label="Find user" placeholder="Name or email" className="min-w-0 flex-1 rounded-lg border px-3 py-2"
            disabled={busy} value={query} onChange={e => { setQuery(e.target.value); setList(undefined); }} />
          <button className="rounded-lg bg-sky-800 px-3 py-2 font-bold text-white" disabled={busy}>Find users</button>
        </form>
        {busy && <p role="status">Loading…</p>}
        {list && !list.users.length && <p>No matching users.</p>}
        {list?.users.map(u => <button key={u._id} disabled={busy} onClick={() => load(1, u._id)}
          className="block w-full break-words border-b py-2 text-left text-sky-800 hover:underline">{u.firstName} {u.lastName} · {u.email}</button>)}
        {list?.pagination?.pages > 1 && <div className="flex gap-3">
          <button disabled={busy || list.pagination.page <= 1} onClick={() => load(list.pagination.page - 1)}>Previous</button>
          <span>{list.pagination.page} / {list.pagination.pages}</span>
          <button disabled={busy || list.pagination.page >= list.pagination.pages} onClick={() => load(list.pagination.page + 1)}>Next</button>
        </div>}
      </>}
  </div>;
}

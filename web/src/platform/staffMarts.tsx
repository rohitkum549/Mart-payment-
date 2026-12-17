import { useState } from 'react';
import { MapPin, Plus, ShieldCheck, Store, UserPlus } from 'lucide-react';
import { api, type Mart, type ConsoleData } from '../../../shared/platform';
import { Empty, roleTitles, SearchBox, Task, type Saved } from './staffShared';

type Editor = { close: () => void; saved: Saved };

function Proposal({ area, ...editor }: Editor & { area: string }) {
  async function save(data: FormData) {
    await api('/marts', 'POST', {
      code: String(data.get('code')).trim().toUpperCase(),
      name: data.get('name'),
      address: data.get('address'),
      latitude: Number(data.get('latitude')),
      longitude: Number(data.get('longitude')),
      radius: Number(data.get('radius')),
    });
    return 'Proposal sent for review. Shoppers will see the mart after approval.';
  }
  return (
    <Task {...editor} title="Add mart" submit="Submit proposal" save={save}>
      <p>Propose a mart in {area}. Use the surveyed centre and entry radius.</p>
      <label>
        Mart name
        <input name="name" required maxLength={80} />
      </label>
      <label>
        Mart code
        <input
          name="code"
          required
          maxLength={32}
          pattern={'[A-Za-z0-9_\\-]+'}
          placeholder="e.g. KOL4"
        />
      </label>
      <label>
        Address
        <input name="address" required maxLength={200} />
      </label>
      <div className="desk-fields">
        <label>
          Latitude
          <input name="latitude" type="number" required min={-90} max={90} step="any" />
        </label>
        <label>
          Longitude
          <input name="longitude" type="number" required min={-180} max={180} step="any" />
        </label>
      </div>
      <label>
        Radius (m)
        <input name="radius" type="number" min={1} max={1000} required />
      </label>
    </Task>
  );
}

function MartReview({ mart, ...editor }: Editor & { mart: Mart }) {
  const [status, setStatus] = useState(mart.status === 'active' ? 'suspended' : 'active');
  const action =
    status === 'active'
      ? 'Activate mart'
      : status === 'rejected'
        ? 'Reject proposal'
        : 'Suspend mart';
  async function save() {
    await api('/marts/' + encodeURIComponent(mart.code), 'PUT', { status });
    return mart.name + ' is now ' + status + '.';
  }
  return (
    <Task {...editor} title="Review mart" save={save} submit={action} danger={status !== 'active'}>
      <div>
        <strong>
          {mart.name} · {mart.code} · {mart.area}
        </strong>
        <p>{mart.address}</p>
        <small>
          {mart.latitude}, {mart.longitude} · {mart.radius} m radius
        </small>
      </div>
      {mart.status === 'pending' && (
        <label>
          Decision
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Activate</option>
            <option value="rejected">Reject</option>
          </select>
        </label>
      )}
      <p>
        {status === 'active'
          ? 'This mart will appear in nearby results.'
          : 'Shoppers will be unable to enter this mart.'}
      </p>
    </Task>
  );
}

type MartProps = {
  marts: Mart[];
  area: string | null;
  canReview: boolean;
  saved: Saved;
};

export function Marts({ marts, area, canReview, saved }: MartProps) {
  const [query, setQuery] = useState('');
  const [proposal, setProposal] = useState(false);
  const [selected, setSelected] = useState<Mart>();
  const results = marts
    .filter((m) =>
      [m.name, m.code, m.address, m.area, m.status].join(' ').toLowerCase().includes(query),
    )
    .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'));

  return (
    <>
      <div className="between desk-toolbar">
        <SearchBox label="Find a mart" onChange={setQuery} />
        {!canReview && (
          <button className="primary" onClick={() => setProposal(true)}>
            <Plus />
            Add mart
          </button>
        )}
      </div>
      {results.length === 0 && (
        <Empty>{query ? 'No matching marts.' : 'No marts in this area yet.'}</Empty>
      )}
      {results.map((m) => (
        <article key={m.code} className="desk-record">
          <div className="desk-identity">
            <span className="desk-icon">
              <Store />
            </span>
            <div>
              <strong>{m.name}</strong>
              <small>
                {m.code} · {m.address}
              </small>
            </div>
          </div>
          <span className="desk-place">
            <MapPin />
            {m.area} · {m.radius} m
          </span>
          <span className={'desk-badge ' + m.status}>{m.status}</span>
          {canReview && m.status !== 'rejected' && (
            <button onClick={() => setSelected(m)}>
              {m.status === 'pending' ? 'Review' : m.status === 'active' ? 'Suspend' : 'Activate'}
            </button>
          )}
        </article>
      ))}
      {proposal && area && <Proposal area={area} close={() => setProposal(false)} saved={saved} />}
      {selected && (
        <MartReview mart={selected} close={() => setSelected(undefined)} saved={saved} />
      )}
    </>
  );
}

type Member = ConsoleData['staff'][number];
type TeamProps = ConsoleData & { saved: Saved };

function Assignment({
  areas,
  marts,
  member,
  ...editor
}: Editor & Pick<ConsoleData, 'areas' | 'marts'> & { member?: Member }) {
  const [role, setRole] = useState<string>(member?.role ?? 'admin');
  const revoke = role === 'shopper';
  async function save(data: FormData) {
    await api('/staff', 'PUT', Object.fromEntries(data));
    return revoke
      ? 'Staff access revoked. Shopper access remains available.'
      : 'Staff assignment saved.';
  }
  return (
    <Task
      {...editor}
      title={member ? 'Manage access' : 'Assign staff'}
      submit={revoke ? 'Revoke access' : 'Save assignment'}
      save={save}
      danger={revoke}
    >
      <p>Use the email of a registered shopper. Saving replaces any previous staff assignment.</p>
      <label>
        Email address
        <input
          required
          name="email"
          type="email"
          readOnly={!!member}
          defaultValue={member?.email}
        />
      </label>
      <label>
        Role
        <select name="role" value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="admin">Area admin</option>
          <option value="catalogue">Catalogue</option>
          <option value="exit">Exit checker</option>
          {member && <option value="shopper">Revoke staff access</option>}
        </select>
      </label>
      {role === 'admin' && (
        <label>
          Area
          <select required name="area" defaultValue={member?.area ?? ''}>
            <option value="">Select area</option>
            {areas.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
      )}
      {(role === 'catalogue' || role === 'exit') && (
        <label>
          Mart
          <select required name="code" defaultValue={member?.code ?? ''}>
            <option value="">Select active mart</option>
            {marts
              .filter((m) => m.status === 'active')
              .map((m) => (
                <option key={m.code} value={m.code}>
                  {m.name} · {m.code}
                </option>
              ))}
          </select>
        </label>
      )}
      {revoke && <p>This person will only have shopper access.</p>}
    </Task>
  );
}

export function Team({ staff, areas, marts, saved }: TeamProps) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Member | 'new'>();
  const results = staff.filter((m) =>
    [m.email, m.code, m.area, roleTitles[m.role]].join(' ').toLowerCase().includes(query),
  );
  return (
    <>
      <div className="between desk-toolbar">
        <SearchBox label="Find staff" onChange={setQuery} />
        <button className="primary" onClick={() => setSelected('new')}>
          <UserPlus />
          Assign staff
        </button>
      </div>
      {results.length === 0 && (
        <Empty>{query ? 'No matching staff.' : 'No staff assigned yet.'}</Empty>
      )}
      {results.map((m) => (
        <article key={m.email} className="desk-record">
          <div className="desk-identity">
            <span className="desk-icon">
              <ShieldCheck />
            </span>
            <div>
              <strong>{m.email}</strong>
              <small>{roleTitles[m.role]}</small>
            </div>
          </div>
          <span className="desk-place">
            <MapPin />
            {m.code ?? m.area}
          </span>
          <button onClick={() => setSelected(m)}>Manage</button>
        </article>
      ))}
      {selected && (
        <Assignment
          areas={areas}
          marts={marts}
          member={selected === 'new' ? undefined : selected}
          saved={saved}
          close={() => setSelected(undefined)}
        />
      )}
    </>
  );
}

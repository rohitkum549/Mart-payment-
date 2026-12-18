import { useState } from 'react';
import { ReceiptText } from 'lucide-react';
import { api, type ReturnCase } from '../../../shared/platform';
import { money } from '../shared';
import { Empty, Items, Task, linesCount, type Saved } from './staffShared';

function Decision({
  ticket,
  saved,
  close,
}: {
  ticket: ReturnCase;
  saved: Saved;
  close: () => void;
}) {
  const deciding = ticket.status === 'requested';
  const [action, setAction] = useState(deciding ? 'approve' : 'check');

  async function save(data: FormData) {
    const { status } = await api<{ status: string }>('/orders/' + ticket.id + '/action', 'POST', {
      action,
      reason: deciding ? data.get('reason') : undefined,
    });
    if (status === 'paid') return 'Return declined. The shopper can use their exit pass.';
    if (status === 'refunded') return 'Refund confirmed.';
    return 'Refund status is ' + status + '. Check again before releasing the items.';
  }
  return (
    <Task
      title={deciding ? 'Review return' : 'Check refund'}
      close={close}
      saved={saved}
      submit={deciding ? 'Confirm decision' : 'Refresh status'}
      save={save}
    >
      <small>
        {ticket.code} · {ticket.id}
      </small>
      <p>{ticket.reason}</p>
      <Items {...ticket} />
      {deciding ? (
        <>
          <label>
            Decision
            <select value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="approve">Approve full refund · {money(ticket.total)}</option>
              {!ticket.late && <option value="decline">Decline return</option>}
            </select>
          </label>
          <label>
            Decision reason
            <input name="reason" required maxLength={200} />
          </label>
          <p>
            {action === 'approve'
              ? 'Approval starts a full refund to the original payment method.'
              : 'Declining will restore the shopper’s exit pass.'}
          </p>
        </>
      ) : (
        <p>Look up the original refund with the payment provider.</p>
      )}
    </Task>
  );
}

export function Returns({ cases, saved }: { cases: ReturnCase[]; saved: Saved }) {
  const [selected, setSelected] = useState<ReturnCase>();
  if (!cases.length) return <Empty>No returns waiting for review.</Empty>;
  return (
    <>
      {cases.map((ticket) => {
        const count = linesCount(ticket.items);
        return (
          <article className="desk-record" key={ticket.id}>
            <div className="desk-identity">
              <span className="desk-icon">
                <ReceiptText />
              </span>
              <div>
                <strong>
                  {ticket.code} · {ticket.id.slice(0, 8)}
                </strong>
                <small>{ticket.reason}</small>
              </div>
            </div>
            <span className="desk-place">
              {count} {count === 1 ? 'pack' : 'packs'} · {money(ticket.total)}
            </span>
            <span className="desk-badge pending">{ticket.status}</span>
            {ticket.external ? (
              <span>Contact payment support</span>
            ) : (
              <button onClick={() => setSelected(ticket)}>
                {ticket.status === 'requested' ? 'Review return' : 'Check refund'}
              </button>
            )}
          </article>
        );
      })}
      {selected && (
        <Decision ticket={selected} saved={saved} close={() => setSelected(undefined)} />
      )}
    </>
  );
}

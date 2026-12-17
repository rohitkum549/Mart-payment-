import { useState, type FormEvent, type ReactNode } from 'react';
import { CircleAlert, Inbox, Search } from 'lucide-react';
import type { Line } from '../../../shared/platform';
import { money } from '../shared';
import { Modal } from '../Scanner';

export const roleTitles = {
  admin: 'Area admin',
  super_admin: 'Super admin',
  catalogue: 'Catalogue',
  exit: 'Exit checker',
  shopper: 'Shopper',
};

export function failure(error: unknown) {
  return error instanceof Error ? error.message : 'Please check your connection and try again.';
}

export function Warning({ message }: { message: string }) {
  return (
    message && (
      <p role="alert">
        <CircleAlert />
        {message}
      </p>
    )
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="desk-empty">
      <Inbox />
      {children}
    </div>
  );
}

export function SearchBox({
  label,
  onChange,
}: {
  label: string;
  onChange: (query: string) => void;
}) {
  return (
    <label className="desk-search">
      <Search />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        onChange={(e) => onChange(e.target.value.trim().toLowerCase())}
      />
    </label>
  );
}

export type Saved = (message: string) => void;

type TaskProps = {
  title: string;
  submit: string;
  danger?: boolean;
  children: ReactNode;
  close: () => void;
  save: (data: FormData) => Promise<string>;
  saved: Saved;
};

export function Task({ title, submit, danger, children, close, save, saved }: TaskProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const message = await save(new FormData(event.currentTarget));
      close();
      saved(message);
    } catch (err) {
      setError(failure(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={title} onClose={() => !busy && close()}>
      <form onSubmit={send}>
        <fieldset disabled={busy}>
          {children}
          <Warning message={error} />
          <div className="desk-actions">
            <button type="button" onClick={close}>
              Cancel
            </button>
            <button className={danger ? 'danger' : 'primary'}>{busy ? 'Saving…' : submit}</button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}

export function linesCount(lines: Line[]) {
  return lines.reduce((n, line) => n + line.quantity, 0);
}

export function Items({ items, total }: { items: Line[]; total: number }) {
  const count = linesCount(items);
  return (
    <div className="desk-items">
      {items.map((item) => (
        <div className="between" key={item.barcode}>
          <b className="desk-count">{item.quantity}×</b>
          <div className="grow">
            <strong>{item.name}</strong>
            <small>
              {item.pack} · {item.barcode}
            </small>
          </div>
          {money(item.price * item.quantity)}
        </div>
      ))}
      <div className="between">
        <strong>
          {count} {count === 1 ? 'pack' : 'packs'}
        </strong>
        <strong>{money(total)}</strong>
      </div>
    </div>
  );
}

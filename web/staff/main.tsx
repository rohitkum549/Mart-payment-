import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/dm-sans/index.css';
import '../src/style.css';
import Staff from '../src/Staff';
import { swiftcart, type Session } from '../../shared/client';

function StaffPortal() {
  const [session, setSession] = useState<Session>();
  const [failure, setFailure] = useState('');

  async function refresh() {
    setSession(await swiftcart.session());
  }

  useEffect(() => {
    void refresh().catch((error) => setFailure(error.message));
  }, []);

  return (
    <>
      <header>
        <div className="wrap row">
          <div className="brand row">
            <img src="/mark.svg" width="42" height="39" alt="" />
            SwiftCart
          </div>
          <strong>Staff portal</strong>
        </div>
      </header>
      {session ? (
        <Staff session={session} refresh={refresh} />
      ) : (
        <main className="narrow empty">
          {failure ? (
            <>
              <p role="alert">{failure}</p>
              <button className="primary" onClick={() => location.reload()}>
                Retry
              </button>
            </>
          ) : (
            'Opening staff portal…'
          )}
        </main>
      )}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<StaffPortal />);

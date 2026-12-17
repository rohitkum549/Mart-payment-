// Run on the retailer's integration host. Never pass the bearer token in argv.
import { readFile, writeFile } from 'node:fs/promises';

async function run() {
  const [command, branch, path, after = '0'] = process.argv.slice(2);
  if (
    !['pull', 'push'].includes(command) ||
    !/^[A-Z0-9_-]{1,32}$/.test(branch || '') ||
    !path ||
    !/^\d+$/.test(after)
  )
    throw Error('Usage: node scripts/pos.js pull CODE output.json [after] | push CODE input.json');
  const key = process.env.SWIFTCART_POS_TOKEN;
  if (!key || !/^[A-Za-z0-9_-]{32,128}$/.test(key)) throw Error('Set a branch POS token.');
  const server = new URL(process.env.SWIFTCART_POS_URL);
  if (
    server.protocol !== 'https:' ||
    server.username ||
    server.password ||
    server.pathname !== '/' ||
    server.search ||
    server.hash
  )
    throw Error('Use the HTTPS origin of the SwiftCart service.');
  const url = new URL('/api/pos/' + branch, server);
  const pull = command === 'pull';
  if (pull) url.searchParams.set('after', after);
  const response = await fetch(url, {
    method: pull ? 'GET' : 'PUT',
    body: pull ? undefined : await readFile(path, 'utf8'),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok)
    throw Error(
      'POS request failed with HTTP ' +
        response.status +
        (response.status === 409
          ? '. Reconcile the latest branch events and revision before retrying.'
          : ''),
    );
  const data = await response.json();
  if (data.code !== branch || !Number.isSafeInteger(data.revision))
    throw Error('Unexpected branch response.');
  if (pull) {
    if (
      !Array.isArray(data.events) ||
      !Number.isSafeInteger(data.next) ||
      typeof data.more !== 'boolean'
    )
      throw Error('Invalid POS feed.');
    await writeFile(path, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    console.log(
      JSON.stringify({
        branch,
        revision: data.revision,
        next: data.next,
        more: data.more,
        events: data.events.length,
      }),
    );
  } else console.log(JSON.stringify({ branch, revision: data.revision, replayed: data.replayed }));
}
run().catch((error) => {
  console.error(
    error.code === 'EEXIST'
      ? 'Choose an unused output path.'
      : error instanceof TypeError || error instanceof SyntaxError
        ? 'Check the HTTPS server address, TLS and JSON response.'
        : error.message,
  );
  process.exitCode = 1;
});

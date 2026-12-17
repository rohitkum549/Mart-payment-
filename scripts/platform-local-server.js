import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';

const local = parseEnv(readFileSync(process.argv[2], 'utf8'));
for (const name of ['SUPABASE_URL', 'MART_DATABASE_URL']) {
  if (new URL(local[name]).hostname !== '127.0.0.1')
    throw Error('The local server only supports loopback.');
  process.env[name] = local[name];
}
process.env.SUPABASE_PUBLISHABLE_KEY = 'local-gotrue';
process.env.HOST = '127.0.0.1';
process.env.SWIFTCART_STAGE = 'local';
process.env.SWIFTCART_MODE = 'demo';
await import('../server/platform/index.js');

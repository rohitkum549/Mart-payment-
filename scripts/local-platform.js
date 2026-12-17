import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

// Only for the loopback-bound containers. Never overwrite an existing environment.
const secret = () => randomBytes(32).toString('hex');
const pg = secret();
const login = secret();
const port = Number(process.env.LOCAL_PG_PORT || 55432);
const auth = Number(process.env.LOCAL_AUTH_PORT || 55433);
writeFileSync(
  process.argv[2] ?? '.env.local-platform',
  `LOCAL_PG_PASSWORD=${pg}
LOCAL_API_PASSWORD=${login}
LOCAL_PG_PORT=${port}
LOCAL_AUTH_PORT=${auth}
LOCAL_JWT_SECRET=${secret()}
MART_MIGRATION_URL=postgresql://postgres:${pg}@127.0.0.1:${port}/postgres
MART_DATABASE_URL=postgresql://mart_local:${login}@127.0.0.1:${port}/postgres
SUPABASE_URL=http://127.0.0.1:${auth}
SUPABASE_PUBLISHABLE_KEY=local-gotrue
SWIFTCART_STAGE=local
SWIFTCART_MODE=demo
`,
  { flag: 'wx', mode: 0o600 },
);

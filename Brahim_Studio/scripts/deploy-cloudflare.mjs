// Deploys Brahim Studio to the owner's own Cloudflare account (Workers free plan + D1),
// without ChatGPT Sites. Needs CLOUDFLARE_API_TOKEN (Workers Scripts: Edit, D1: Edit,
// Account Settings: Read) in the environment; it is never printed.
//
//   node scripts/deploy-cloudflare.mjs
//
// What it does:
// 1. builds dist/;
// 2. creates the D1 database `brahim-studio` if it does not exist (keys + optional sync);
// 3. writes dist/wrangler.json with AUTH_MODE=password (owner sign-in, worker/auth.js);
// 4. deploys the Worker, then sets KEY_ENCRYPTION_SECRET to a fresh random value if the
//    Worker does not have one yet (never printed, never stored on disk);
// 5. prints the address and whether OWNER_PASSWORD is set. The owner sets OWNER_PASSWORD
//    themself in the Cloudflare dashboard; until then the site opens nothing.
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

const NAME = 'brahim-studio';
const WRANGLER = ['--yes', 'wrangler@4.176.0'];
const run = (args, opts = {}) => execFileSync('npx', [...WRANGLER, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, WRANGLER_SEND_METRICS: 'false' }, ...opts });

if (!process.env.CLOUDFLARE_API_TOKEN) {
  console.error('CLOUDFLARE_API_TOKEN is missing.');
  process.exit(1);
}

execFileSync('node', ['scripts/build.mjs'], { stdio: 'inherit' });

const listDbs = () => JSON.parse(run(['d1', 'list', '--json']));
let database = listDbs().find((d) => d.name === NAME);
if (!database) {
  run(['d1', 'create', NAME]);
  database = listDbs().find((d) => d.name === NAME);
}
if (!database?.uuid) throw Error('Could not find or create the D1 database.');

await writeFile('dist/wrangler.json', JSON.stringify({
  name: NAME,
  main: 'server/index.js',
  compatibility_date: '2026-06-01',
  workers_dev: true,
  send_metrics: false,
  vars: { AUTH_MODE: 'password' },
  d1_databases: [{ binding: 'DB', database_name: NAME, database_id: database.uuid }],
}, null, 2));

const deployed = run(['deploy', '--config', 'dist/wrangler.json']);
const url = (deployed.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/) || [])[0];

const secrets = JSON.parse(run(['secret', 'list', '--config', 'dist/wrangler.json', '--format', 'json'])).map((s) => s.name);
if (!secrets.includes('KEY_ENCRYPTION_SECRET')) {
  run(['secret', 'put', 'KEY_ENCRYPTION_SECRET', '--config', 'dist/wrangler.json'], { input: randomBytes(48).toString('base64') });
  console.log('KEY_ENCRYPTION_SECRET: set (random, not shown).');
}
console.log('Deployed:', url || '(see the wrangler output above)');
console.log('OWNER_PASSWORD:', secrets.includes('OWNER_PASSWORD') ? 'set' : 'NOT SET: the owner adds it in the Cloudflare dashboard; the site stays closed until then.');

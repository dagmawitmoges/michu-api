// Manage API keys for Michu API v1. Keys raise the rate limit from 60 to 600 requests a minute.
//   node tools/api-key.js create "My app"     prints the key ONCE; only a hash is stored in data/api-keys.json
//   node tools/api-key.js list
//   node tools/api-key.js revoke <id>
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const file = path.join(__dirname, '..', 'data', 'api-keys.json');
const load = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { keys: [] });
const save = (o) => fs.writeFileSync(file, JSON.stringify(o, null, 1));
const hash = (k) => crypto.createHash('sha256').update(k).digest('hex');
const [cmd, arg] = process.argv.slice(2);
const db = load();
if (cmd === 'create') {
  const key = 'mk_' + crypto.randomBytes(24).toString('hex');
  const id = crypto.randomBytes(4).toString('hex');
  db.keys.push({ id, label: arg || 'unnamed', hash: hash(key), created: new Date().toISOString(), active: true });
  save(db);
  console.log(`Key id ${id}. Copy this key now, it is not stored and cannot be shown again:\n${key}`);
} else if (cmd === 'list') {
  for (const k of db.keys) console.log(`${k.id}  ${k.active ? 'active ' : 'revoked'}  ${k.created.slice(0, 10)}  ${k.label}`);
  if (!db.keys.length) console.log('No keys yet.');
} else if (cmd === 'revoke') {
  const k = db.keys.find((x) => x.id === arg);
  if (!k) { console.log('No key with that id.'); process.exit(1); }
  k.active = false; save(db); console.log(`Revoked ${arg}.`);
} else console.log('Usage: node tools/api-key.js create "label" | list | revoke <id>');

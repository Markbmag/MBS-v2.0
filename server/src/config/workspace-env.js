// Append deployment defaults to the existing server configuration once.
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const file = path.resolve(__dirname, '../../.env');
const contents = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
const config = dotenv.parse(contents);
const defaults = { MBS_WORKSPACE_AUTOSTART: '1' };
const missing = Object.entries(defaults).filter(([key]) => !(key in config));
if (missing.length) {
  try { fs.appendFileSync(file, '\n' + missing.map(([k,v]) => k + '=' + v).join('\n') + '\n', {mode: 0o600}); }
  catch (err) { console.warn('[MBS Workspaces] .env:', err.code); }
}
dotenv.config({path: file});

import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';

import {cloudConfig} from '../web/cloud-config-util.mjs';

const web = new URL('../web/', import.meta.url);
const destination = new URL('../dist-capacitor/', import.meta.url);
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";
const marker = /<meta charset="utf-8"\s*\/?\s*>/i;

const entries = (await readdir(web, { withFileTypes: true })).filter(entry =>
  entry.isFile() && /^(?:(?:index|cloud)\.html|[a-z][a-z0-9-]*\.(?:mjs|css)|icon-\d+\.png)$/i.test(entry.name));
if (!entries.some(e => e.name === 'index.html')) throw Error('Missing app HTML');
await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
for (const {name} of entries) {
  if (name === 'cloud-config.mjs') {
    const raw={origin:process.env.WATCHBOARD_CLOUD_ORIGIN,apiKey:process.env.WATCHBOARD_FIREBASE_WEB_API_KEY};
    const config=cloudConfig(raw);
    if((raw.origin||raw.apiKey)&&!config)throw Error('Invalid cloud build configuration');
    await writeFile(new URL(name,destination),'export default '+JSON.stringify(config)+';','utf8');
    continue;
  }
  if (!name.endsWith('.html')) {
    await cp(new URL(name, web), new URL(name, destination));
    continue;
  }
  let html = await readFile(new URL(name, web), 'utf8');
  if (!marker.test(html)) throw Error('No charset tag to attach native CSP to');
  html = html.replace(marker, match => match +
    `<meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="referrer" content="no-referrer">`)
    .replace(/<link\b[^>]*rel="manifest"[^>]*>/i, '');
  await writeFile(new URL(name, destination), html, 'utf8');
}

import {spawnSync} from 'node:child_process';
import {chromium} from 'playwright-core';

export function launchBrowser() {
 const shellCmd=process.platform==='win32'?'where':'which';
 const executablePath=process.env.WATCHBOARD_CHROME||(!process.env.PLAYWRIGHT_BROWSERS_PATH&&
  ['google-chrome','google-chrome-stable','chromium','chromium-browser'].map(name=>spawnSync(shellCmd,[name],{encoding:'utf8'}))
  .find(p=>p.status===0)?.stdout.trim().split(/\r?\n/)[0]);
 return chromium.launch(executablePath?{executablePath}:{});
}

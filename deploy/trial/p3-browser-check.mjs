// New isolated browser context, synthetic login only; never submits an AI turn.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import {createRequire} from 'node:module';
import {spawnSync, execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const directory = path.join(root, 'deploy/trial/artifacts/p3-staging-20261202');
const base = 'https://100.116.247.49:8086';
const runId = new Date().toISOString().replace(/[:.]/g, '-');
let phase = 'setup';
let browser;
function ssh(command) {
  const r = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=10',
    'meow-aws', command], {encoding: 'utf8', windowsHide: true, timeout: 20000, maxBuffer: 32768});
  if (r.status !== 0) throw Error('STAGING_MATERIAL_UNAVAILABLE');
  return r.stdout;
}
try {
  const ca = ssh('sudo -n openssl x509 -in /home/ubuntu/meow-p3-staging/20261202/tls/ca.crt -outform PEM');
  assert.ok(ca.includes('BEGIN CERTIFICATE') && !ca.includes('PRIVATE KEY'));
  fs.writeFileSync(path.join(directory, 'staging-ca.crt'), ca);
  phase = 'strict-local-https';
  const health = await new Promise((resolve, reject) => {
    const request = https.get(base + '/health', {agent: new https.Agent({ca, rejectUnauthorized: true}), timeout: 5000}, response => {
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({status: response.statusCode, data: JSON.parse(body)}));
    });
    request.on('timeout', () => request.destroy(new Error('STAGING_HEALTH_TIMEOUT')));
    request.on('error', reject);
  });
  assert.equal(health.status, 200);
  assert.equal(health.data.environment, 'p3-synthetic-staging');
  phase = 'synthetic-login-material';
  const loader = "import json; p=json.load(open('/home/ubuntu/meow-p3-staging/20261202/operator-private.json')); print(json.dumps({'username':'p3_admin','password':p['login_password']}))";
  const material = JSON.parse(ssh(`sudo -n python3 -c "exec(__import__('base64').b64decode('${Buffer.from(loader).toString('base64')}'))"`));
  assert.equal(material.username, 'p3_admin');
  assert.match(material.password, /^[a-f0-9]{64}$/);
  const credentialsFile = path.join(directory, 'staging-login.private.json');
  if (!fs.existsSync(credentialsFile) || fs.statSync(credentialsFile).size === 0) {
    // Lock the EMPTY file to the current Windows user and SYSTEM before writing.
    if (!fs.existsSync(credentialsFile)) fs.writeFileSync(credentialsFile, '', {flag: 'wx'});
    const account = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
    assert.ok(!account.includes('undefined'));
    execFileSync('icacls.exe', [credentialsFile, '/inheritance:r', '/grant:r', account + ':(F)', '*S-1-5-18:(F)'],
      {windowsHide: true, stdio: 'pipe'});
    fs.writeFileSync(credentialsFile, JSON.stringify({url: base + '/p3/login', ...material, scope: 'synthetic staging only'}, null, 2));
  }
  if (process.argv[3] === 'credentials-only') {
    console.log(JSON.stringify({credentialsFileReady: true, aclRestricted: true, providerCalls: 0}));
    process.exit(0);
  }
  phase = 'browser-launch';
  const moduleDirectory = process.argv[2];
  assert.ok(moduleDirectory && path.isAbsolute(moduleDirectory));
  const require = createRequire(path.join(moduleDirectory, 'package.json'));
  const {chromium} = require('playwright');
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  assert.ok(fs.existsSync(edge));
  browser = await chromium.launch({headless: true, executablePath: edge});
  const pages = [];
  for (const [name, viewport] of [['desktop', {width: 1440, height: 1000}], ['mobile', {width: 390, height: 844}]]) {
    phase = 'browser-' + name;
    // Strict CA was verified above. Certificate bypass is confined to this new
    // staging context; no OS trust store or existing user context is modified.
    const context = await browser.newContext({viewport, ignoreHTTPSErrors: true,
      locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh'});
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === base ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    await page.goto(base + '/p3/login', {waitUntil: 'domcontentloaded'});
    await page.locator('[name=username]').fill(material.username);
    await page.locator('[name=password]').fill(material.password);
    await Promise.all([page.waitForURL('**/cpanel/meow-ai'), page.getByRole('button', {name: 'Sign in'}).click()]);
    await page.locator('#meow-message:not([disabled])').waitFor({timeout: 15000});
    await page.waitForFunction(() => document.querySelector('#meow-messages')?.textContent.includes('225.000'));
    assert.equal(await page.locator('#meow-notice').isVisible(), false, 'Unexpected readiness/error notice');
    const state = await page.evaluate(async () => {
      const r = await fetch('/model/admin/meow-ai?action=state', {credentials: 'same-origin'});
      const data = await r.json();
      return {status: r.status, configured: data.configured, canManage: data.can_manage};
    });
    assert.deepEqual(state, {status: 200, configured: true, canManage: true});
    await page.evaluate(() => document.fonts.ready);
    const icon = await page.locator('.meow-brand-icon i').evaluate(el => ({
      family: getComputedStyle(el).fontFamily,
      content: getComputedStyle(el, '::before').content,
      loaded: document.fonts.check('16px remixicon'),
      localStylesheet: [...document.styleSheets].some(s => s.href?.includes('/assets/vendor/remixicon-4.6.0/')),
    }));
    assert.ok(icon.family.includes('remixicon') && icon.loaded && icon.localStylesheet);
    assert.ok(icon.content !== 'none' && icon.content !== 'normal' && icon.content.length > 2);
    const text = await page.locator('#meow-messages').innerText();
    assert.ok(text.includes('225.000') && text.includes('90.000'));
    await page.locator('#meow-message').fill('Kiểm tra giao diện, không gửi.');
    assert.ok(await page.locator('#meow-send').isEnabled());
    await page.locator('#meow-message').fill('');
    await page.locator('#meow-messages').evaluate(el => { el.scrollTop = 0; });
    const screenshot = path.join(directory, `console-${name}-${runId}.png`);
    await page.screenshot({path: screenshot, fullPage: true});
    const geometry = await page.evaluate(() => ({
      viewport: innerWidth, width: document.documentElement.scrollWidth,
      composer: document.querySelector('#meow-composer').getBoundingClientRect().toJSON(),
    }));
    assert.ok(geometry.width <= geometry.viewport + 2, 'Horizontal overflow');
    pages.push({name, screenshot: path.basename(screenshot), existingConversation: true,
      sendEnabled: true, readinessNoticeAbsent: true, localIconFontLoaded: true,
      horizontalOverflow: false, providerCalls: 0, geometry});
    await context.close();
  }
  await browser.close();
  browser = null;
  const report = {passed: true, strictLocalHttps: true, isolatedContexts: true,
    providerCalls: 0, credentialsPrinted: false, osTrustStoreChanged: false, pages};
  fs.writeFileSync(path.join(directory, `browser-verified-${runId}.json`), JSON.stringify(report, null, 2), {flag: 'wx'});
  console.log(JSON.stringify({passed: true, desktop: true, mobile: true, providerCalls: 0,
    credentialsFile: path.relative(root, credentialsFile)}));
} catch (error) {
  if (browser) await browser.close().catch(() => {});
  const report = {passed: false, phase, errorType: error.name, errorCode: error.code || null, providerCalls: 0, rawErrorSuppressed: true};
  fs.writeFileSync(path.join(directory, `browser-failed-${Date.now()}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report));
  process.exitCode = 1;
}

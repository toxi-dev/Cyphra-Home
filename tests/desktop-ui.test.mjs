/* MPL-2.0. Browserless DOM and Gecko service fixtures. No profile, network or installer. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import vm from 'node:vm';

const app = process.env.CYPHRA_TEST_DESKTOP_APP;
const root = app ? pathToFileURL(resolve(app) + '/') : new URL('../', import.meta.url);
const browser = new URL(app ? 'runtime/cyphra/browser/' : 'browser/', root);
const load = name => readFileSync(new URL(name, browser), 'utf8');
const { EDITION } = await import(new URL('modules/edition.sys.mjs', browser));
const setup = await import(new URL('modules/setup.sys.mjs', browser));
const appearance = await import(new URL('modules/appearance.sys.mjs', browser));
const newsPolicy = await import(new URL('modules/news-policy.sys.mjs', browser));
const home = EDITION.id === 'home';
const label = home ? 'Home' : EDITION.public ? 'Public' : 'Byte Team';
const uri = 'resource://cyphra-home/newtab.xhtml';
const template = app ? new URL('runtime/cyphra-home/newtab.xhtml', root)
  : new URL(home ? 'chrome/newtab-home.xhtml' : 'chrome/newtab.xhtml', browser);
const metadata = JSON.parse(readFileSync(new URL('cyphra.json', root)));
const parse = path => JSON.parse(execFileSync('python3', ['-c', `
import sys,json,xml.etree.ElementTree as ET
def node(n):
    return [n.tag,n.attrib,n.text or '',[node(c) for c in n]]
print(json.dumps(node(ET.parse(sys.argv[1]).getroot())))
`, fileURLToPath(path)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }));

// Only the subset of chrome/XHTML used by the installed handlers is provided.
class Element extends EventTarget {
  constructor(doc, tag) { super(); this.doc = doc; this.tag = tag; }
  attributes = new Map();
  children = [];
  textContent = '';
  style = { setProperty() {}, removeProperty() {} };
  dataset = {};
  classList = {
    add: value => this.classList.toggle(value, true),
    toggle: (value, on) => {
      const current = new Set((this.className || '').split(' ').filter(Boolean));
      if (on) current.add(value); else current.delete(value);
      this.className = [...current].join(' ');
    },
  };
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === 'class') this.className = value;
    if (name === 'id') this.id = value;
    if (name === 'hidden') this.hidden = true;
    if (name.startsWith('data-')) this.dataset[name.slice(5)] = value;
  }
  removeAttribute(name) { this.attributes.delete(name); }
  getAttribute(name) { return this.attributes.get(name) ?? null; }
  toggleAttribute(name, on) { if (on) this.setAttribute(name, ''); else this.removeAttribute(name); }
  append(...nodes) { for (const n of nodes) {
    if (n.parentElement) n.parentElement.children = n.parentElement.children.filter(child => child !== n);
    n.parentElement = this; this.children.push(n); } }
  appendChild(node) { this.append(node); }
  insertBefore(node) { node.parentElement = this; this.children.unshift(node); }
  replaceChildren(...nodes) {
    this.children = [];
    if (typeof nodes[0] === 'string') this.textContent = nodes[0];
    else this.append(...nodes);
  }
  all() { return [this, ...this.children.flatMap(n => n.all())]; }
  querySelector(selector) {
    return this.all().find(n => selector.startsWith('.') ? n.className?.split(' ').includes(selector.slice(1)) : n.tag === selector);
  }
  closest(tag) { return this.tag === tag ? this : this.parentElement?.closest(tag); }
  focus() { this.doc.activeElement = this; }
  openPopup() { this.state = 'open'; this.dispatchEvent(new Event('popupshown')); }
  hidePopup() { this.state = 'closed'; this.dispatchEvent(new Event('popuphidden')); }
  fire(type, attrs = {}) { this.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), attrs)); }
}
function documentFor(documentURI) {
  const doc = { documentURI, createElementNS: (_, tag) => new Element(doc, tag),
    createXULElement: tag => new Element(doc, tag),
    getElementById: id => doc.documentElement.all().find(node => node.id === id),
    querySelector: selector => doc.documentElement.querySelector(selector) };
  function inflate([name, attrs, text, children]) {
    const node = new Element(doc, name.split('}').pop());
    for (const [k,v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.textContent = text;
    node.append(...children.map(inflate));
    return node;
  }
  doc.documentElement = documentURI === uri ? inflate(parse(template)) : new Element(doc, 'window');
  return doc;
}

function desktop(t, prefs = new Map(), privacy = { info: { updatedAt: null } }, migrationAvailable = true) {
  const doc = documentFor('chrome://browser/content/browser.xhtml');
  const get = doc.getElementById;
  const events = [];
  const read = (key, fallback) => prefs.get(key) ?? fallback;
  const write = (key, value) => prefs.set(key, value);
  const Services = { prefs: { getBoolPref: read, getStringPref: read, getIntPref: read,
    savePrefFile: file => assert.equal(file, null), setBoolPref: write, setStringPref: write, setIntPref: write, addObserver() {}, removeObserver() {},
    prefHasUserValue: key => prefs.has(key), prefIsLocked: () => false, clearUserPref: key => prefs.delete(key) } };
  globalThis.Services = Services;
  t.after(() => { delete globalThis.Services; });
  doc.documentElement.setAttribute('cyphra-version', metadata.version);
  doc.documentElement.setAttribute('windowtype','navigator:browser');
  for (const id of ['mainPopupSet', 'TabsToolbar', 'nav-bar-customization-target', 'browser',
    'cmd_newNavigatorTab', 'Tools:Downloads']) {
    const node = doc.createXULElement('box');
    node.id = id;
    node.doCommand = () => events.push(id);
    doc.documentElement.append(node);
  }
  const selectedBrowser = { browsingContext: { top: { id: 8 }, originAttributes: {} },
    currentURI: { scheme: 'resource', spec: uri } };
  const win = Object.assign(new EventTarget(), {
    document: doc, CyphraEdition: EDITION, CyphraModes: { info: () => ({ mode: EDITION.defaultMode }) },
    SidebarController: { toggle: id => events.push(id) },
    matchMedia: () => Object.assign(new EventTarget(), { matches: true }),
    gBrowser: { selectedBrowser, tabContainer: new EventTarget() },
    MutationObserver: class { observe() {} disconnect() {} },
    setInterval() {}, clearInterval() {},
  });
  const folders = [];
  win.openWebLinkIn = (url, where) => events.push([url, where]);
  Object.assign(win.gBrowser, {
    tabGroups: [],
    addTrustedTab(url) { events.push(url); return { url }; },
    addTabGroup(tabs, options) {
      assert.equal(tabs.length, 1);
      const group = { ...options, tabs };
      this.tabGroups.push(group);
      return group;
    },
  });
  const modules = {
    'PlacesUtils.sys.mjs': { PlacesUtils: { bookmarks: {
      TYPE_FOLDER: 2, toolbarGuid: 'toolbar',
      async fetch(query, visit) { folders.forEach(visit); },
      async insert(item) { folders.push(item); events.push(item.parentGuid + ':' + item.title); },
    } } },
    'AddonManager.sys.mjs': { AddonManager: { isInstallEnabled: type => type === 'application/x-xpinstall' } },
    'MigrationUtils.sys.mjs': { MigrationUtils: { showMigrationWizard: owner => {
      assert.equal(owner, win);
      events.push('wizard');
    } } },
    'news-policy.sys.mjs': newsPolicy,
    'setup.sys.mjs': setup,
    'appearance.sys.mjs': appearance,
    'privacy.sys.mjs': { Privacy: privacy },
    'dns.sys.mjs': { DNS: { info: () => ({ selection: EDITION.defaultDNS }) } },
    'sync.sys.mjs': { Sync: { info: () => ({ configured: false }) } },
    'github-updates.sys.mjs': { GitHubUpdates: { info: () => ({ currentVersion: metadata.version }) } },
    'ContextualIdentityService.sys.mjs': {},
  };
  if (!migrationAvailable) delete modules['MigrationUtils.sys.mjs'];
  const scope = { Services, ChromeUtils: { importESModule: spec => modules[spec.split('/').at(-1)] } };
  for (const name of ['cyphra-ui','settings-ui','tools-ui']) vm.runInNewContext(load('chrome/' + name + '.js'), scope);
  scope.CyphraSettings.install(win);
  scope.CyphraUI.install(win);
  scope.CyphraTools.install(win);
  return { win, get, events, prefs, doc, selectedBrowser };
}

test(EDITION.id + ' — local starters and add-on discovery require separate clicks', async t => {
  const prefs = new Map([['xpinstall.signatures.required', true]]);
  const { win, get, events, selectedBrowser } = desktop(t, prefs);
  const baseline = new Map(prefs);
  const click = async id => { get(id).fire('click'); await new Promise(resolve => setImmediate(resolve)); };
  get('cyphra-settings-toolbar').fire('command');
  const name = get('cyphra-starter-name');
  assert.equal(name.value, home ? 'Reading' : EDITION.public ? 'Projects' : 'Research');
  name.value = '   ';
  await click('cyphra-create-group');
  await click('cyphra-create-folder');
  assert.deepEqual(events, []);
  name.value = '  Weekend  ';
  await click('cyphra-create-group');
  await click('cyphra-create-group');
  assert.deepEqual(events, [uri]);
  assert.equal(win.gBrowser.tabGroups[0].label, 'Weekend');
  await click('cyphra-create-folder');
  await click('cyphra-create-folder');
  assert.deepEqual(events, [uri, 'toolbar:Weekend']);
  assert.deepEqual(prefs, baseline);
  selectedBrowser.browsingContext.originAttributes.privateBrowsingId = 1;
  name.value = 'Private';
  for (const id of ['cyphra-create-group', 'cyphra-create-folder', 'cyphra-browse-extensions']) await click(id);
  assert.equal(events.length, 2);
  selectedBrowser.browsingContext.originAttributes.privateBrowsingId = 0;
  get('cyphra-settings-toolbar').fire('command');
  prefs.set('xpinstall.signatures.required', false);
  await click('cyphra-browse-extensions');
  assert.equal(events.length, 2);
  prefs.set('xpinstall.signatures.required', true);
  await click('cyphra-browse-extensions');
  assert.deepEqual(events.slice(2), [['https://addons.mozilla.org/firefox/extensions/', 'tab']]);
});

test(EDITION.id + ' — unavailable migration is omitted', t => {
  const { get } = desktop(t, new Map(), undefined, false);
  get('cyphra-settings-toolbar').fire('command');
  assert.ok(!get('cyphra-browse-extensions'));
  assert.ok(!get('cyphra-import-appearance') && !get('cyphra-settings-tab-data'));
});

test(EDITION.id + ' — private windows cannot launch migration', async t => {
  const { get, events, selectedBrowser } = desktop(t);
  selectedBrowser.browsingContext.originAttributes.privateBrowsingId = 1;
  get('cyphra-settings-toolbar').fire('command');
  for (const id of ['cyphra-import-appearance', 'cyphra-import-data']) {
    assert.equal(get(id).disabled, true);
    get(id).fire('click');
  }
  await Promise.resolve();
  assert.deepEqual(events, []);
});

test(EDITION.id + ' — filter update button reports completion and guards private tabs', async t => {
  const calls = [];
  const privacy = {
    info: { updatedAt: null },
    async updateFilterLists(options) {
      calls.push(options.isPrivate);
      this.info.updatedAt = '2026-10-04T00:00:00Z';
    },
  };
  const { get, selectedBrowser } = desktop(t, new Map(), privacy);
  get('cyphra-settings-toolbar').fire('command');
  get('cyphra-settings-tab-privacy').fire('click');
  const button = get('cyphra-update-filters');
  assert.equal(button.textContent, 'Update filter lists');
  button.fire('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [false]);
  assert.match(get('cyphra-filter-status').textContent, /^Filter lists updated.*2026-10-04/);
  assert.equal(button.disabled, false);
  selectedBrowser.browsingContext.originAttributes.privateBrowsingId = 1;
  button.fire('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [false]);
  assert.match(get('cyphra-filter-status').textContent, /normal window/);
});

test(EDITION.id + ' — brand, toolbar, settings keyboard navigation and profile appearance', t => {
  const { get, doc, events, prefs } = desktop(t);
  assert.equal(EDITION.id, metadata.edition);
  assert.equal(doc.documentElement.getAttribute('cyphra-home-browser') === 'true', home);
  assert.ok(doc.documentElement.all().some(node => node.textContent === 'Update filter lists'));
  assert.ok(get('cyphra-brand').getAttribute('aria-label').includes(label));
  get('cyphra-brand').fire('click');
  assert.deepEqual(events, ['cmd_newNavigatorTab']);
  for (const id of ['cyphra-tools','cyphra-mode','cyphra-containers','cyphra-developer-tools']) {
    assert.equal(!!get(id), !home, id);
  }
  assert.equal(!!get('cyphra-github-token'), !EDITION.public);
  const gear = get('cyphra-settings-toolbar');
  gear.fire('command');
  const tabs = doc.querySelector('.cyphra-settings-tabs');
  const pages = doc.querySelector('.cyphra-settings-pages');
  assert.equal(doc.activeElement, get('cyphra-settings-tab-appearance'));
  for (const [key, name] of [['ArrowRight','general'],['ArrowLeft','appearance'],['ArrowDown','general'],['ArrowDown','home'],['End','updates'],['Home','appearance']]) {
    pages.scrollTop = 320;
    tabs.fire('keydown', { key });
    assert.equal(doc.activeElement.id, 'cyphra-settings-tab-' + name);
    assert.equal(pages.scrollTop, 0);
    assert.equal(tabs.children.filter(n => n.tabIndex === 0).length, 1);
    assert.equal(get('cyphra-settings-' + name).hidden, false);
  }
  get('cyphra-theme-light').fire('click');
  assert.equal(prefs.get('cyphra.ui.theme'), 'light');
  assert.equal(get('cyphra-theme-light').getAttribute('aria-pressed'),'true');
  get('cyphra-settings-panel').fire('keydown', { key: 'Escape' });
  assert.equal(doc.activeElement, gear);
  assert.equal(gear.getAttribute('aria-expanded'), 'false');
});

test(EDITION.id + ' — reopening an existing profile restores both appearance selections', t => {
  const first = desktop(t);
  first.get('cyphra-settings-toolbar').fire('command');
  first.get('cyphra-theme-light').fire('click');
  for (const [key, value] of [['pinStyle','list'], ['backdrop','dots']]) {
    const control = first.get('cyphra-appearance-' + key);
    control.value = value;
    control.fire('change');
  }
  const accents = doc => doc.querySelector('.cyphra-accent-choices').children;
  accents(first.doc).find(n => n.dataset.accent === 'teal').fire('click');
  first.get('cyphra-settings-panel').fire('keydown', { key: 'Escape' });

  // Recreate the window and settings controls with only the saved preferences.
  const next = desktop(t, new Map(first.prefs));
  next.get('cyphra-settings-toolbar').fire('command');
  assert.equal(next.get('cyphra-appearance-pinStyle').value, 'list');
  assert.equal(next.get('cyphra-appearance-backdrop').value, 'dots');
  const pressed = nodes => nodes.filter(n => n.getAttribute('aria-pressed') === 'true');
  assert.deepEqual(pressed(accents(next.doc)).map(n => n.dataset.accent), ['teal']);
  const themes = next.doc.documentElement.all().filter(n => n.dataset.theme);
  assert.deepEqual(pressed(themes).map(n => n.dataset.theme), ['light']);
});

test(EDITION.id + ' — Shields keeps focus visible and clears site details when changing tabs', t => {
  const { win, get, doc, selectedBrowser } = desktop(t);
  const anchor = get('cyphra-shields');
  const details = get('cyphra-shields-details');
  const strict = () => details.all().concat(doc.querySelector('.cyphra-shields-modes').children)
    .find(n => n.dataset.mode === 'strict');
  const site = 'http://127.0.0.1:8765/';
  selectedBrowser.currentURI = { scheme: 'http', host: '127.0.0.1', spec: site };
  win.CyphraPrivacy = {
    ready: true,
    getSiteMode(spec, id) { assert.equal(spec, site); assert.equal(id, 8); return 'strict'; },
    stats: () => ({ blocked: 0, filters: 0, strict: 0, telemetry: 0 }),
    recentBlocks: () => [],
  };
  anchor.fire('command');
  assert.equal(anchor.getAttribute('aria-expanded'), 'true');
  assert.equal(doc.querySelector('.cyphra-shields-site').textContent, '127.0.0.1');
  assert.equal(doc.querySelector('dd').textContent, '0');
  assert.equal(strict().getAttribute('aria-pressed'), 'true');
  // Home keeps strict mode inside a disclosure. Focus its visible summary.
  assert.equal(doc.activeElement, home ? details.querySelector('summary') : strict());
  details.open = true;
  get('cyphra-shields-panel').fire('keydown', { key: 'Escape' });
  assert.equal(doc.activeElement, anchor);
  assert.equal(anchor.getAttribute('aria-expanded'), 'false');
  anchor.fire('command');
  assert.equal(doc.activeElement, strict());
  selectedBrowser.currentURI = { scheme: 'resource', spec: uri };
  selectedBrowser.browsingContext.top.id = 9;
  win.gBrowser.tabContainer.dispatchEvent(new Event('TabSelect'));
  assert.equal(get('cyphra-shields-content').getAttribute('data-state'), 'no-site');
  assert.equal(doc.querySelector('.cyphra-shields-site').textContent, 'Current tab');
  assert.equal(strict().disabled, true);
  assert.equal(strict().getAttribute('aria-pressed'), 'false');
});

test(EDITION.id + ' — Shields distinguishes unavailable, zero and per-tab counts', t => {
  const { win, get, doc, selectedBrowser } = desktop(t);
  const show = () => get('cyphra-shields').fire('command');
  const count = () => doc.querySelector('dd').textContent;
  const state = () => get('cyphra-shields-content').getAttribute('data-state');
  show();
  assert.equal(state(), 'pending');
  assert.equal(count(), '—');
  const stats = { blocked: 0, filters: 0, strict: 0, telemetry: 0 };
  win.CyphraPrivacy = { ready: true, getSiteMode: () => 'standard',
    stats(id) { assert.equal(id, 8); return stats; }, recentBlocks: () => [] };
  show();
  assert.equal(state(), 'no-site');
  assert.equal(count(), '0');
  const buttons = doc.querySelector('.cyphra-shields-modes').children;
  assert.ok(buttons.every(n => n.disabled && n.getAttribute('aria-pressed') === 'false'));
  selectedBrowser.currentURI = new URL('https://example.org/');
  selectedBrowser.currentURI.scheme = 'https';
  stats.blocked = 17;
  stats.filters = 12;
  show();
  assert.equal(state(), 'on');
  assert.match(get('cyphra-shields-description').textContent, /ads and trackers on this device/);
  assert.equal(get('cyphra-shields-details').querySelector('dd').textContent, '12');
  assert.equal(buttons[0].getAttribute('aria-pressed'), 'true');
  assert.equal(count(), '17');
  const host = 'notes.' + 'x'.repeat(60) + '.example.test';
  selectedBrowser.currentURI = { scheme: 'https', host, spec: 'https://' + host + '/local-fixture' };
  const entry = { host: 'blocked.' + host, kind: 'filter', count: 2 };
  win.CyphraPrivacy.recentBlocks = () => [entry];
  win.CyphraPrivacy.getSiteMode = () => 'off';
  show();
  assert.equal(doc.querySelector('.cyphra-shields-site').textContent, host);
  assert.equal(state(), 'off');
  assert.equal(doc.activeElement, buttons.at(-1));
  const recent = doc.querySelector('.cyphra-shields-recent');
  const item = recent.children[0];
  assert.equal(item.children[0].textContent, entry.host);
  win.gBrowser.tabContainer.dispatchEvent(new Event('TabSelect'));
  assert.equal(recent.children[0], item);
  entry.count++;
  win.gBrowser.tabContainer.dispatchEvent(new Event('TabSelect'));
  assert.equal(recent.children[0].children[1].textContent, '3');
  doc.querySelector('.cyphra-shields-close').fire('click');
  assert.equal(doc.activeElement, get('cyphra-shields'));
  show();
  assert.equal(get('cyphra-shields-content').all().filter(n => n.tag === 'dd').length, home ? 2 : 4);
  get('cyphra-shields-panel').fire('keydown', { key: 'Escape' });
  assert.equal(doc.activeElement, get('cyphra-shields'));
});

test(EDITION.id + ' — new tab routes trusted clicks, honors Customize and keeps news opt-in', async t => {
  const { win, get, events, doc, prefs } = desktop(t);
  const page = documentFor(uri);
  const node = page.getElementById;
  assert.equal(page.querySelector('script'), undefined);
  assert.equal(page.querySelector('form').getAttribute('action'), 'https://search.brave.com/search');
  assert.equal(node('cyphra-home-search').getAttribute('placeholder'), 'Search the web');
  assert.equal(node('cyphra-home-search').getAttribute('name'), 'q');
  assert.equal(page.querySelector('.search-submit').getAttribute('aria-label'), 'Search');
  assert.ok(page.querySelector('.search-submit').querySelector('svg'));
  assert.doesNotMatch(page.documentElement.all().map(n => n.textContent).join(' '), /Brave|DuckDuckGo|Firefox|LibreWolf/i);
  assert.equal(!!node('cyphra-home-briefing-section'), !home);
  const Privacy = { ready: false, totals: { blocked: 37 } };
  let privateWindow = false;
  const calls = [];
  // Provide only the imported Gecko dependencies. Execute both actor classes unchanged.
  function actor(side) {
    const name = 'CyphraHome' + side;
    const source = load('modules/' + name + '.sys.mjs').replace(/^import .*;$/gm,'').replace('export class','class');
    return vm.runInNewContext(source + '\nnew ' + name + '()', {
      Services: globalThis.Services, JSWindowActorChild: class {}, JSWindowActorParent: class {}, EDITION, URL,
      Privacy, ...setup, ...appearance, ...newsPolicy, PrivateBrowsingUtils: { isWindowPrivate: () => privateWindow },
      News: { state: () => ({ articles: [] }), weather: async city => { calls.push(city); if (city === 'Offline') throw new Error(); return 0; },
        refresh: ({provider}) => { calls.push(provider); return { articles: [] }; } },
      PlacesUtils: { bookmarks: { TYPE_BOOKMARK: 1, fetch(_, add) {
        for (const href of ['file:///tmp/ignore','https://example.org/']) add({ type: 1, title: 'Pinned', url: { href } });
      } } },
    });
  }
  const parent = actor('Parent'), child = actor('Child');
  const top = { embedderElement: { ownerDocument: { defaultView: win } } };
  top.top = top;
  Object.assign(parent, { browsingContext: top, manager: { documentURI: { spec: uri } } });
  Object.assign(child, { browsingContext: top, document: page,
    sendQuery: (name, data) => parent.receiveMessage({ name, data }) });
  await child.handleEvent({ type:'DOMContentLoaded', target:page, isTrusted:true });
  assert.equal(page.querySelector('.brand-edition').textContent, ' ' + label);
  assert.equal(node('cyphra-home-pins').children.length, 1);
  assert.equal(node('cyphra-home-pins').querySelector('a').href, 'https://example.org/');
  assert.equal(node('cyphra-home-context').textContent, home ? '' : EDITION.defaultMode === 'work' ? 'Work profile' : 'Personal profile');
  const click = (id, isTrusted = true) => child.handleEvent({ type: 'click', button: 0, isTrusted,
    target: node('cyphra-home-' + id).querySelector('svg') || node('cyphra-home-' + id), preventDefault() {} });
  const welcome = node('cyphra-welcome');
  assert.equal(welcome.hidden, false);
  await click('start', false);
  assert.equal(prefs.has('cyphra.home.welcomeDismissed'), false);
  privateWindow = true;
  await child.refreshHome();
  assert.equal(welcome.hidden, true);
  await click('skip');
  assert.equal(prefs.has('cyphra.home.welcomeDismissed'), false);
  privateWindow = false;
  await child.refreshHome();
  await click('skip');
  await child.refreshHome();
  assert.equal(welcome.hidden, true);
  assert.equal(page.activeElement, node('cyphra-home-customize'));
  assert.equal(prefs.has('cyphra.ui.theme'), false);
  prefs.delete('cyphra.home.welcomeDismissed');
  await child.refreshHome();
  await click('start');
  assert.equal(doc.activeElement, get('cyphra-settings-title'));
  assert.equal(prefs.has('cyphra.home.welcomeDismissed'), false);
  assert.deepEqual(events, []);
  get('cyphra-import-appearance').fire('click');
  await Promise.resolve();
  assert.deepEqual(events.splice(0), ['wizard']);
  await click('library-history', false);
  assert.equal(events.length, 0);
  for (const action of ['bookmarks','history','downloads']) await click('library-' + action);
  assert.deepEqual(events, ['viewBookmarksSidebar','viewHistorySidebar','Tools:Downloads']);
  await click('customize');
  assert.equal(doc.activeElement, get('cyphra-settings-tab-home'));
  const pin = node('cyphra-home-pins').querySelector('a');
  pin.focus();
  for (const [key, value] of [['backdrop','aurora'], ['pinStyle','tiles']]) {
    const control = get('cyphra-appearance-' + key);
    control.value = value;
    control.fire('change');
    assert.equal(prefs.get('cyphra.home.' + key), value);
  }
  await child.refreshHome();
  assert.equal(page.documentElement.getAttribute('cyphra-backdrop'), 'aurora');
  assert.equal(page.documentElement.getAttribute('cyphra-pins'), 'tiles');
  assert.equal(node('cyphra-home-pins').querySelector('a'), pin);
  assert.equal(page.activeElement, pin);
  const check = get('cyphra-appearance-showLibrary');
  assert.equal(check.checked, true);
  check.checked = false;
  check.fire('change');
  assert.equal(prefs.get('cyphra.home.showLibrary'), false);
  const widget = async (id, value) => {
    const input = get('cyphra-widget-' + id);
    input.value = value;
    input.fire('change');
    await child.refreshHome();
  };
  const news = node(home ? 'cyphra-home-news-section' : 'cyphra-home-briefing-section');
  assert.equal(node('cyphra-widget-count').textContent, 'Unavailable');
  assert.equal(node('cyphra-widget-blocked').hidden, false);
  assert.ok(news.hidden && node('cyphra-widget-weather').hidden && node('cyphra-widget-mail').hidden);
  assert.ok((await parent.receiveMessage({ name: 'Cyphra:RefreshNews' })).error);
  assert.equal(await parent.receiveMessage({ name: 'Cyphra:Weather' }), null);
  Privacy.ready = true;
  await widget('weather', 'wttr');
  assert.equal(node('cyphra-widget-count').textContent, '37');
  await widget('city', 'https://example.org/');
  assert.equal(node('cyphra-home-weather').disabled, true);
  await widget('city', 'Valletta');
  await widget('city', 'bad/region');
  assert.equal(prefs.get('cyphra.home.widget.city'), 'Valletta');
  assert.equal(get('cyphra-widget-city').value, 'Valletta');
  await widget('city', '');
  assert.equal(node('cyphra-home-weather').disabled, true);
  await widget('city', 'Valletta');
  await widget('mail', 'proton');
  assert.ok(!newsPolicy.NEWS_FEEDS.some(feed => /bbc/i.test(feed.id + feed.url)));
  prefs.set('cyphra.home.widget.news', 'bbc'); // Legacy choice must not issue a request.
  await child.refreshHome();
  assert.equal(news.hidden, true);
  assert.ok((await parent.receiveMessage({ name: 'Cyphra:RefreshNews' })).error);
  assert.deepEqual(calls, []);
  if (home) assert.ok(!get('cyphra-widget-news'));
  else await widget('news', 'cisa');
  assert.equal(news.hidden, home);
  assert.deepEqual(calls, []);
  privateWindow = true;
  await child.refreshHome();
  assert.equal(node('cyphra-home-library').hidden, true);
  assert.match(node('cyphra-home-context').textContent, /Private window/);
  assert.ok(news.hidden && node('cyphra-widget-weather').hidden && node('cyphra-widget-mail').hidden);
  for (const id of ['library-history','refresh','weather','mail']) await click(id);
  for (const name of ['Weather','RefreshNews','Mail']) await parent.receiveMessage({name:'Cyphra:' + name});
  assert.equal(events.length, 3);
  assert.deepEqual(calls, []);
  privateWindow = false;
  await child.refreshHome();
  await click('refresh', false);
  await click('weather', false);
  assert.deepEqual(calls, []);
  await click('refresh');
  await click('weather');
  assert.match(node('cyphra-weather-value').textContent, /0 °C/);
  await widget('city', 'Offline');
  await click('weather');
  assert.match(node('cyphra-weather-value').textContent, /Unavailable/);
  await click('mail');
  assert.deepEqual(events.pop(), ['https://mail.proton.me/', 'tab']);
  for (const id of [...(home ? [] : ['news']), 'weather','mail','ads']) await widget(id, 'off');
  for (const id of ['refresh','weather','mail']) await click(id);
  assert.equal(node('cyphra-widget-blocked').hidden, true);
  assert.deepEqual(calls, [...(home ? [] : ['cisa']), 'Valletta','Offline']);
  assert.equal(events.length, 3);
  parent.manager.documentURI.spec = 'https://example.org/';
  assert.equal(await parent.receiveMessage({ name: 'Cyphra:OpenBookmarks' }), null);
});

test(EDITION.id + ' — saved engine labels migrate without touching unrelated profile choices', async () => {
  const ordinary = 'browser.urlbar.placeholderName';
  const priv = ordinary + '.private';
  const values = new Map([[ordinary, 'DuckDuckGo'], [priv, 'Old Search'], ['browser.search.selectedEngine', 'Old Search'],
    ['cyphra.ui.theme', 'light'], ['cyphra.dns.selection', 'system'], ['browser.startup.homepage', 'https://saved.example/']]);
  const brave = { name: 'Brave Search', getSubmission: q => ({ uri: { spec: 'https://search.brave.com/search?q=' + q } }) };
  const stale = { name: 'Old Search' };
  const engines = new Set([stale, brave]);
  const search = { init: async () => {}, getEngineByName: name => name === brave.name ? brave : undefined,
    CHANGE_REASON: { ENTERPRISE: 1 }, defaultEngine: stale, defaultPrivateEngine: stale,
    setDefault(engine) { this.defaultEngine = engine; }, setDefaultPrivate(engine) { this.defaultPrivateEngine = engine; },
    getEngines: () => [...engines], removeEngine: engine => engines.delete(engine) };
  const prefs = { prefHasUserValue: k => values.has(k), clearUserPref: k => values.delete(k),
    setStringPref: (k,v) => values.set(k,v), setBoolPref: (k,v) => values.set(k,v) };
  const code = load('modules/search.sys.mjs').replace(/^import .*$/m, '').replace('export const Search', 'const Search');
  vm.runInNewContext(code + '\nSearch.start();', { SearchService: search, Services: { prefs, obs: { addObserver() {} } } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(values.get('cyphra.search.ready'), true);
  assert.equal(values.get(ordinary), brave.name);
  assert.equal(values.get(priv), brave.name);
  assert.equal(values.has('browser.search.selectedEngine'), false);
  assert.equal(search.defaultEngine, brave);
  assert.equal(search.defaultPrivateEngine, brave);
  assert.deepEqual([...engines], [brave]);
  assert.equal(values.get('cyphra.ui.theme'), 'light');
  assert.equal(values.get('cyphra.dns.selection'), 'system');
  assert.equal(values.get('browser.startup.homepage'), 'https://saved.example/');
});

test(EDITION.id + ' — automatic setup uses the pre-bootstrap snapshot and only completes on explicit input', t => {
  const marker = 'cyphra.home.welcomeDismissed';
  for (const scenario of ['fresh', 'resume', 'existing', 'dismissed', 'locked', 'private', 'popup', 'background', 'early']) {
    const { win, get, prefs, doc, selectedBrowser, events } = desktop(t);
    const services = globalThis.Services;
    const frames = [];
    let saves = 0;
    services.prefs.savePrefFile = file => { assert.equal(file, null); saves++; };
    services.prefs.prefIsLocked = key => scenario === 'locked' && key === marker;
    if (scenario === 'existing' || scenario === 'resume') prefs.set('cyphra.ready', true);
    if (scenario === 'resume') prefs.set('cyphra.home.firstRunPending', true);
    if (scenario === 'dismissed') prefs.set(marker, true);
    if (scenario === 'private') selectedBrowser.browsingContext.originAttributes.privateBrowsingId = 1;
    const offer = setup.createSetup(services, {
      isWindowPrivate: w => !!w.gBrowser.selectedBrowser.browsingContext.originAttributes.privateBrowsingId,
    });
    prefs.set('cyphra.ready', true);
    function prepare(w) {
      w.gBrowserInit = { delayedStartupFinished: scenario !== 'early' };
      w.requestAnimationFrame = callback => frames.push(callback);
      w.document.getElementById('cyphra-settings-toolbar').getClientRects = () => [{}];
      w.document.querySelectorAll = () => w.document.documentElement.all().filter(n => n.tag === 'panel');
      services.focus = { activeWindow: w };
      services.wm = { getMostRecentWindow: () => w };
      offer(w);
    }
    const panel = get('cyphra-settings-panel');
    let attempts = 0;
    const show = panel.openPopup.bind(panel);
    panel.openPopup = () => { attempts++; };
    prepare(win);
    if (scenario === 'popup') get('cyphra-shields-panel').state = 'open';
    if (scenario === 'background') services.focus.activeWindow = {};
    frames.splice(0).forEach(run => run());
    assert.equal(attempts, Number(['fresh', 'resume'].includes(scenario)), scenario);
    assert.equal(prefs.has(marker), scenario === 'dismissed');
    assert.equal(saves, 0);
    assert.deepEqual(events, []);
    if (['background', 'popup'].includes(scenario)) {
      services.focus.activeWindow = win;
      get('cyphra-shields-panel').state = 'closed';
      win.dispatchEvent(new Event(scenario === 'popup' ? 'popuphidden' : 'activate'));
      frames.splice(0).forEach(run => run());
      assert.equal(attempts, 1);
      assert.equal(prefs.has(marker), false);
      show();
      assert.equal(prefs.has(marker), false);
      panel.hidePopup();
      assert.equal(prefs.has(marker), false);
      assert.equal(prefs.get('cyphra.home.firstRunPending'), true);
    }
    if (scenario === 'fresh' || scenario === 'resume') {
      const second = desktop(t, prefs);
      prepare(second.win);
      frames.splice(0).forEach(run => run());
      assert.equal(second.get('cyphra-settings-panel').state, undefined);
      show();
      assert.equal(doc.activeElement, get('cyphra-settings-title'));
      assert.equal(prefs.has(marker), false);
      assert.equal(panel.getAttribute('noautohide'), 'true');
      get('cyphra-setup-finish').fire('click');
      assert.equal(prefs.has('cyphra.home.firstRunPending'), false);
      assert.equal(prefs.get(marker), true);
      assert.equal(saves, 1);
      panel.hidePopup();
    }
    panel.openPopup = show;
    get('cyphra-settings-toolbar').fire('command');
    assert.equal(get('cyphra-settings-appearance').hidden, false);
    if (['locked', 'private'].includes(scenario)) assert.equal(prefs.has(marker), false);
  }
});

test(EDITION.id + ' — native manager is independent of the signed catalog', async t => {
  const { win, get, events } = desktop(t);
  win.openTrustedLinkIn = (...args) => events.push(args);
  get('cyphra-settings-toolbar').fire('command');
  assert.equal(get('cyphra-browse-extensions'), undefined);
  assert.deepEqual(events, []);
  get('cyphra-addons-manager').fire('click');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, [['about:addons', 'tab']]);
});

test(EDITION.id + ' — welcome reuses live controls and restores ordinary Settings', t => {
  const prefs = new Map([['cyphra.ui.theme', 'light'], ['cyphra.ready', true]]);
  const { get, doc, events } = desktop(t, prefs);
  const panel = get('cyphra-settings-panel');
  const gear = get('cyphra-settings-toolbar');
  const layout = get('cyphra-appearance-homeLayout');
  const slot = layout.parentElement.parentElement.parentElement;
  const css = readFileSync(new URL('chrome/settings.css', browser), 'utf8');
  assert.match(css, /#cyphra-settings-content\[data-setup\]\s*\{[^}]*100vw[^}]*100vh/);
  assert.ok(css.includes("#cyphra-settings-content:not([data-setup]) .cyphra-settings-footer:has(#cyphra-settings-status:empty)"));
  const open = panel.openPopup.bind(panel);
  const calls = [];
  panel.openPopup = (...args) => { calls.push(args); open(); };
  gear.fire('command');
  assert.equal(prefs.has('cyphra.home.welcomeDismissed'), false);
  for (const escape of [true, false]) {
    assert.equal(calls.at(-1)[0], gear);
    assert.equal(calls.at(-1)[1], 'after_end');
    get('cyphra-reopen-setup').fire('click');
    assert.equal(calls.at(-1)[0], null);
    assert.match(doc.activeElement.textContent, /^Welcome to /);
    assert.equal(get('cyphra-setup-finish').hidden, false);
    assert.equal(layout.closest('fieldset'), get('cyphra-settings-appearance'));
    assert.equal(prefs.get('cyphra.ui.theme'), 'light');
    if (escape) panel.fire('keydown', { key: 'Escape' });
    else get('cyphra-setup-finish').fire('click');
    assert.equal(doc.activeElement, gear);
    assert.equal(layout.parentElement.parentElement.parentElement, slot);
    gear.fire('command');
    assert.equal(get('cyphra-settings-title').textContent, 'Settings');
    assert.equal(get('cyphra-setup-finish').hidden, true);
  }
  assert.deepEqual(events, []);
});

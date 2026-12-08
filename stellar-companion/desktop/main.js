'use strict';

const {app, BrowserWindow, ipcMain, Menu, nativeTheme, protocol, screen, Tray} = require('electron');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {DatabaseSync} = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const geometry = require('./geometry.json');
const lines = require('./expressions');
const {assess, bubbleDuration} = require('./status');

const assets = path.join(__dirname, '..', 'assets');
const dataDir = process.env.STELLAR_DESKTOP_DATA || path.join(process.env.LOCALAPPDATA, 'stellar-companion');
const prefsPath = path.join(dataDir, 'desktop-prefs.json');
const diagnostics = process.argv.includes('--diagnostics');
const maximumRatio = Math.max(...Object.values(geometry).flatMap(skin => Object.values(skin.frames)
  .map(({box}) => (box[2] - box[0]) / (box[3] - box[1]))));
const minSize = 140;
const maxSize = 420;
const panelWidth = 290;
const dockWidth = 44;
const stageBottom = 12;
const spokenPhases = new Set(['thinking', 'continue', 'tool', 'background']);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

app.setName('Gemini娘');
app.setPath('userData', path.join(dataDir, 'desktop-profile'));
protocol.registerSchemesAsPrivileged([{scheme: 'stellar', privileges: {standard: true, secure: true}}]);

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return {}; }
}

function serveLocalFiles() {
  const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.webp': 'image/webp'};
  protocol.handle('stellar', async request => {
    const {host, pathname} = new URL(request.url);
    if (host !== 'desktop') return new Response(null, {status: 404});
    const match = /^\/assets\/([a-z0-9-]+)\/(0[1-9]|1[0-2])\.webp$/.exec(pathname);
    let file;
    if (match && Object.hasOwn(geometry, match[1])) {
      file = path.join(assets, match[1] === 'arena' ? '' : match[1], match[2] + '.webp');
    } else if (/^\/desktop\/(index\.html|renderer\.js|style\.css)$/.test(pathname)) {
      file = path.join(__dirname, path.basename(pathname));
    }
    if (!file) return new Response(null, {status: 404});
    try { return new Response(await fs.promises.readFile(file), {headers: {'Content-Type': types[path.extname(file)]}}); }
    catch { return new Response(null, {status: 404}); }
  });
}

function start() {
  serveLocalFiles();
  fs.mkdirSync(dataDir, {recursive: true});
  const runtime = readJson(path.join(__dirname, 'runtime.json'));
  const prefs = {size: 180, offset: {x: 0, y: 0}, ...readJson(prefsPath)};
  let db;
  try {
    db = new DatabaseSync(path.join(dataDir, 'panel.sqlite3'), {readOnly: true, timeout: 120});
    const oldSkin = db.prepare("SELECT value FROM prefs WHERE key = 'skin'").get()?.value;
    prefs.skin ||= oldSkin;
  } catch { /* Hooks may not have created the database yet. */ }
  if (!Object.hasOwn(geometry, prefs.skin)) prefs.skin = 'arena';
  const win = new BrowserWindow({
    title: 'Gemini娘', width: 265, height: 242, show: false, transparent: true,
    frame: false, resizable: false, hasShadow: false, skipTaskbar: true,
    webPreferences: {preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true}
  });
  win.setIgnoreMouseEvents(true, {forward: true});
  win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  win.webContents.on('will-navigate', event => event.preventDefault());
  const tray = new Tray(path.join(assets, 'avatar.png'));
  let target = {visible: false};
  let composer;
  let tracker;
  let reader;
  let readerSince = 0;
  let quitting = false;
  let ready = false;
  let ignore = true;
  let panel = false;
  let drag;
  let activity = Date.now();
  let reaction;
  let pokes = 0;
  let lastPoke = 0;
  let rendered;
  let surface = {};
  let nextMutter = 0;
  let mutterUntil = 0;

  function persist() {
    fs.writeFileSync(prefsPath + '.tmp', JSON.stringify(prefs));
    fs.renameSync(prefsPath + '.tmp', prefsPath);
  }

  function setIgnore(value) {
    if (value === ignore) return;
    ignore = value;
    win.setIgnoreMouseEvents(value, {forward: true});
  }

  function layout() {
    if (!target.rect) return null;
    const host = screen.screenToDipRect(null, target.rect);
    let anchor = drag?.destination;
    if (!anchor && Number.isFinite(prefs.placement?.x) && Number.isFinite(prefs.placement?.y)) {
      anchor = {x: host.x + prefs.placement.x * host.width, y: host.y + prefs.placement.y * host.height};
    }
    const area = anchor ? screen.getDisplayNearestPoint({x: Math.round(anchor.x), y: Math.round(anchor.y)}).workArea :
      screen.getDisplayMatching(host).workArea;
    // Auto placement stays near the input; manual placement can use the whole desktop.
    const left = anchor ? area.x : Math.max(host.x, area.x);
    const top = anchor ? area.y : Math.max(host.y, area.y);
    const right = anchor ? area.x + area.width : Math.min(host.x + host.width, area.x + area.width);
    const bottom = anchor ? area.y + area.height : Math.min(host.y + host.height, area.y + area.height);
    if (right <= left || bottom <= top) return null;
    // Keep the native transparent window stable while any size control is in use.
    const capacity = panel ? maxSize : prefs.size;
    const dock = dockWidth + (panel ? panelWidth + 6 : 0);
    const width = Math.min(right - left, Math.ceil(capacity * maximumRatio) + dock + 12);
    const height = Math.min(bottom - top, capacity + 62);
    return {host, anchor, left, top, right, bottom, width, height, center: Math.max(0, width - dock) / 2};
  }

  function position() {
    const region = ready && target.visible && !prefs.hidden ? layout() : null;
    if (!region) {
      if (win.isVisible()) win.hide();
      setIgnore(true);
      drag = undefined;
      return;
    }
    const {anchor, left, top, right, bottom, width, height, center} = region;
    const input = composer?.rect ? screen.screenToDipRect(null, composer.rect) : null;
    let x = right - width - 10;
    let y = bottom - height - 8;
    if (input) {
      const after = input.x + input.width + 16;
      const before = input.x - width - 16;
      if (after + width <= right) x = after;
      else if (before >= left) x = before;
      else y = input.y - height - 10;
      if (after + width <= right || before >= left) y = input.y + input.height + 46 - height;
    }
    if (anchor) {
      x = anchor.x - center;
      y = anchor.y - height + stageBottom;
    } else if (prefs.offset) {
      // Keep the last layout until the first drag or reset after upgrading.
      x += prefs.offset.x;
      y += prefs.offset.y;
    }
    const bounds = {
      x: Math.round(clamp(x, left, right - width)),
      y: Math.round(clamp(y, top, bottom - height)),
      width, height
    };
    const current = win.getBounds();
    if (bounds.width !== current.width || bounds.height !== current.height) win.setBounds(bounds);
    else if (bounds.x !== current.x || bounds.y !== current.y) win.setPosition(bounds.x, bounds.y);
    if (!win.isVisible()) win.showInactive();
  }

  function eventState() {
    try {
      db ??= new DatabaseSync(path.join(dataDir, 'panel.sqlite3'), {readOnly: true, timeout: 120});
      const selected = composer?.session;
      const row = selected ? db.prepare('SELECT state FROM states WHERE id = ?').get(selected) : undefined;
      return row && JSON.parse(row.state);
    } catch { return undefined; }
  }

  function update(force = false) {
    if (!ready || !target.visible || prefs.hidden) return;
    const state = eventState();
    const now = Date.now();
    const status = assess(state, surface, now);
    if (!status.waiting) {
      nextMutter = 0;
      mutterUntil = 0;
    } else if (now >= nextMutter) {
      mutterUntil = now + bubbleDuration.mutter;
      nextMutter = now + 80_000 + Math.random() * 30_000;
    }
    let key = status.waiting ? 'drift' : status.phase;
    if (status.recentResult) key = status.recentResult;
    if (key === 'standby' && now - Math.max(activity, state?.updated ?? 0) > 300_000) key = 'sleep';
    if (reaction?.until > now && !status.recentResult) key = reaction.key;
    const speaking = Boolean(key === 'standby' || status.recentResult || (key === 'drift' && now < mutterUntil) ||
      (reaction?.until > now && key === reaction.key) || spokenPhases.has(key));
    const connection = {
      chat: composer?.title || (composer?.session ? '已识别会话' : composer?.rect ? '新会话' : '尚未识别会话'),
      source: status.source,
      work: status.waiting ? '等待中' : lines[status.phase][1],
      result: status.result ? lines[status.result][1] : '未收到确认结果',
      event: status.fromHook ? state.event : null
    };
    const pose = [key, state?.tool, speaking].join('/');
    const signature = JSON.stringify([pose, state?.model, prefs.skin, connection]);
    if (!force && signature === rendered?.signature) return;
    const [number, , ...options] = lines[key] || lines.standby;
    const alternatives = options.filter(line => line !== rendered?.line);
    const line = pose === rendered?.pose ? rendered.line :
      alternatives[Math.floor(Math.random() * alternatives.length)] || options[0];
    rendered = {signature, pose, line};
    win.webContents.send('view', {
      frame: String(number).padStart(2, '0'), message: speaking ? line.replace('{tool}', () => state?.tool || '工具') : '',
      model: state?.model, geometry: geometry[prefs.skin], skin: prefs.skin,
      size: prefs.size, pinned: Boolean(prefs.pinned), dark: nativeTheme.shouldUseDarkColors,
      panel, panelWidth, widestRatio: maximumRatio, connection
    });
    if (diagnostics) {
      fs.writeFileSync(path.join(dataDir, 'desktop-diagnostics.json'), JSON.stringify({
        visible: win.isVisible(), topmost: win.isAlwaysOnTop(), anchored: Boolean(composer?.rect), window: win.getBounds(),
        host: target.rect, composer: composer?.rect ?? null, frame: number, key, skin: prefs.skin
      }));
    }
  }

  function toggle(show = prefs.hidden) {
    prefs.hidden = !show;
    if (!show) panel = false;
    position();
    update(true);
    persist();
  }

  tray.setToolTip('Gemini娘');
  tray.setContextMenu(Menu.buildFromTemplate([
    {label: '显示 / 隐藏', click: () => toggle()},
    {label: '设置', click: () => { panel = true; toggle(true); }},
    {label: '退出', click: () => app.quit()}
  ]));
  tray.on('double-click', () => toggle());

  function child(file, executable, args, onLine, onClose) {
    const process = spawn(executable, args.concat(path.join(__dirname, file)),
      {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']});
    process.stdin.on('error', () => {});
    process.on('error', () => {});
    const output = createInterface({input: process.stdout});
    output.on('line', line => {
      try { onLine(JSON.parse(line)); } catch { /* Ignore incomplete child output. */ }
    });
    process.on('close', () => { output.close(); onClose(); });
    return process;
  }

  function track() {
    if (quitting) return;
    const args = ['-B', '-u', path.join(__dirname, 'follow-window.py'),
      '--pet-hwnd', win.getNativeWindowHandle().readBigUInt64LE().toString()];
    if (diagnostics) args.push('--diagnostics');
    tracker = spawn(runtime.python || 'python.exe', args, {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']});
    tracker.stdin.on('error', () => {});
    tracker.on('error', () => {});
    const output = createInterface({input: tracker.stdout});
    output.on('line', line => {
      try {
        const latest = JSON.parse(line);
        if (latest.window !== target.window) surface = {};
        if (latest.window !== target.window || JSON.stringify(latest.rect) !== JSON.stringify(target.rect)) composer = undefined;
        if (latest.activity !== target.activity) activity = Date.now();
        const becomingVisible = latest.visible && !target.visible;
        target = latest;
        position();
        if (becomingVisible) update(true);
        if (diagnostics) fs.writeFileSync(path.join(dataDir, 'desktop-tracker.json'), JSON.stringify(target));
        if (!target.visible && diagnostics) fs.writeFileSync(path.join(dataDir, 'desktop-diagnostics.json'), '{"visible":false}');
      } catch { /* Ignore incomplete child output. */ }
    });
    tracker.on('close', () => {
      output.close();
      if (quitting) return;
      target = {visible: false};
      position();
      setTimeout(track, 2000).unref();
    });
  }

  function refreshComposer() {
    if (!target.visible || !target.window) return;
    if (readerSince) {
      if (Date.now() - readerSince > 4000) reader.kill();
      return;
    }
    if (!reader) {
      const ps = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      reader = child('composer.ps1', ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File'], latest => {
        readerSince = 0;
        if (latest.window !== target.window) return;
        const session = latest.session ?? (latest.rect ? 'new' : null);
        if (surface.session !== session) {
          surface = {session};
          reaction = undefined;
          nextMutter = 0;
          mutterUntil = 0;
        }
        if (typeof latest.busy === 'boolean') {
          const now = Date.now();
          if (latest.busy && !surface.busy) surface.busySince = now;
          if (!latest.busy && surface.busy) surface.idleAt = now;
          surface.busy = latest.busy;
          surface.observed = true;
        } else {
          surface.busy = false;
          surface.observed = false;
        }
        composer = latest;
        position();
        update();
      }, () => { reader = undefined; readerSince = 0; });
    }
    readerSince = Date.now();
    reader.stdin.write(String(target.window) + '\n');
  }

  ipcMain.on('action', ({sender}, action, value) => {
    if (sender !== win.webContents) return;
    switch (action) {
      case 'ready': update(true); return;
      case 'hit': if (!drag) setIgnore(!value); return;
      case 'interaction': activity = Date.now(); return;
      case 'hide': toggle(false); return;
      case 'panel': panel = !panel; break;
      case 'pin': prefs.pinned = !prefs.pinned; break;
      case 'size':
        if (Number.isFinite(value)) prefs.size = Math.max(minSize, Math.min(maxSize, Math.round(value)));
        break;
      case 'skin':
        if (Object.hasOwn(geometry, value)) prefs.skin = value;
        break;
      case 'auto':
        prefs.size = 180;
        delete prefs.placement;
        delete prefs.offset;
        break;
      case 'poke': {
        const now = Date.now();
        pokes = now - lastPoke < 6000 ? pokes + 1 : 1;
        lastPoke = now;
        const sequence = ['happy', 'happy', 'proud', 'blank', 'angry', 'angry', 'bowl'];
        reaction = {key: sequence[Math.min(pokes, 7) - 1], until: now + bubbleDuration.poke};
        rendered = undefined;
        update(true);
        return;
      }
      case 'drag-start': {
        const region = layout();
        if (!prefs.pinned && region) {
          const bounds = win.getBounds();
          drag = {pointer: screen.getCursorScreenPoint(),
            x: bounds.x + region.center, y: bounds.y + bounds.height - stageBottom};
        }
        return;
      }
      case 'drag-move':
        if (drag) {
          const point = screen.getCursorScreenPoint();
          drag.destination = {x: drag.x + point.x - drag.pointer.x, y: drag.y + point.y - drag.pointer.y};
          position();
        }
        return;
      case 'drag-end': {
        const region = layout();
        if (drag?.destination && region) {
          const bounds = win.getBounds();
          const {host} = region;
          prefs.placement = {
            x: (bounds.x + region.center - host.x) / host.width,
            y: (bounds.y + bounds.height - stageBottom - host.y) / host.height
          };
          delete prefs.offset;
        }
        drag = undefined;
        break;
      }
      default: return;
    }
    position();
    update(true);
    persist();
  });

  win.webContents.on('did-finish-load', () => { ready = true; position(); update(true); });
  win.loadURL('stellar://desktop/desktop/index.html');
  nativeTheme.on('updated', () => update(true));
  screen.on('display-metrics-changed', position);
  screen.on('display-removed', position);
  const tick = setInterval(() => {
    update();
    if (ignore || drag || !win.isVisible()) return;
    const point = screen.getCursorScreenPoint();
    const bounds = win.getBounds();
    if (point.x < bounds.x || point.y < bounds.y || point.x >= bounds.x + bounds.width || point.y >= bounds.y + bounds.height) setIgnore(true);
  }, 300);
  const poll = setInterval(refreshComposer, 450);
  track();
  app.on('second-instance', (_event, argv) => argv.includes('--quit') ? app.quit() : toggle(true));
  app.on('before-quit', () => {
    quitting = true;
    clearInterval(tick);
    clearInterval(poll);
    tracker?.kill();
    reader?.kill();
    tray.destroy();
    db?.close();
  });
}

if (!app.requestSingleInstanceLock() || process.argv.includes('--quit')) app.quit();
else app.whenReady().then(start);


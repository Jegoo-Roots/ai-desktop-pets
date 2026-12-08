'use strict';

const {app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeTheme, globalShortcut, protocol} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const {spawn} = require('node:child_process');
const {createInterface} = require('node:readline');
const {randomBytes} = require('node:crypto');
const {familyFor} = require('./state');
const {SessionRouter} = require('./session-router');
const geometry = require('../assets/geometry.json');
const widestRatio = Math.max(...Object.values(geometry).flatMap(skin =>
  Object.values(skin.frames).map(({box}) => (box[2] - box[0]) / (box[3] - box[1]))));

const codexHome = process.env.CODEX_HOME || path.join(process.env.USERPROFILE, '.codex');
const local = path.join(process.env.GPT_CHAN_LOCAL || process.env.LOCALAPPDATA, 'gpt-chan-codex');
const roaming = path.join(process.env.GPT_CHAN_ROAMING || app.getPath('appData'), 'gpt-chan-codex');
app.setPath('userData', path.join(roaming, 'electron'));
protocol.registerSchemesAsPrivileged([{scheme: 'chan', privileges: {standard: true, secure: true}}]);

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return fallback; }
}

function writeJSON(file, value) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(value, null, 2));
  fs.renameSync(file + '.tmp', file);
}

function defaultFamily() {
  try {
    const config = fs.readFileSync(path.join(codexHome, 'config.toml'), 'utf8').split(/^\s*\[/m)[0];
    return familyFor(config.match(/^\s*model\s*=\s*["']([^"']+)["']/m)?.[1]);
  } catch { return null; }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(start);
}

function start() {
  const mime = {'.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8', '.webp': 'image/webp'};
  protocol.handle('chan', async request => {
    const url = new URL(request.url);
    const allowed = /^\/(?:companion\/(?:index\.html|style\.css|renderer\.js)|assets\/(?:astra|sol)\/\d{2}\.webp)$/;
    if (url.host !== 'companion' || !allowed.test(url.pathname)) return new Response(null, {status: 404});
    const asset = path.join(__dirname, '..', url.pathname.slice(1));
    try {
      return new Response(await fs.promises.readFile(asset), {
        headers: {'Content-Type': mime[path.extname(asset)]}
      });
    } catch {
      return new Response(null, {status: 404});
    }
  });
  fs.mkdirSync(local, {recursive: true});
  fs.mkdirSync(roaming, {recursive: true});
  const prefsPath = path.join(roaming, 'prefs.json');
  const prefs = readJSON(prefsPath, {});
  prefs.models ??= {};
  const fallback = defaultFamily();
  prefs.size ??= prefs.models[fallback]?.size || 240;
  prefs.followWindow ??= true;
  let displayState = {};
  let chatTitle = '';
  let target = {visible: false};
  let standalone = prefs.position;
  let panelWidth = 222;
  let ready = false;
  let drag = null;
  let passThrough = true;
  let panel = false;
  let window;
  let tray;

  const skin = () => {
    const mode = displayState.model ? displayState.family || 'other' : fallback || 'other';
    prefs.models[mode] ??= {};
    const options = prefs.models[mode];
    const choice = ['astra', 'sol'].includes(options.skin) ? options.skin : mode === 'astra' ? 'astra' : 'sol';
    return {mode, options, choice};
  };

  function render() {
    if (!window || window.isDestroyed()) return;
    const {mode, options, choice} = skin();
    window.webContents.send('view', {
      ...displayState, mode, skin: choice, geometry: geometry[choice],
      size: prefs.size, pinned: Boolean(prefs.pinned), override: options.skin || '',
      dark: nativeTheme.shouldUseDarkColors, panel, panelWidth, widestRatio, follow: prefs.followWindow,
      chatTitle
    });
  }

  function place() {
    const codex = prefs.followWindow && target.visible ? screen.screenToDipRect(null, target.rect) : null;
    const display = codex ? screen.getDisplayMatching(codex) :
      screen.getDisplayNearestPoint(standalone ?? screen.getCursorScreenPoint());
    const {workArea: area} = display;
    // Reserve the full size range while settings are open, so the slider never moves under the pointer.
    const layoutSize = panel ? 420 : prefs.size;
    const closedWidth = Math.max(154, Math.ceil(layoutSize * widestRatio) + 56);
    const height = Math.min(area.height, layoutSize + 62);
    panelWidth = Math.max(150, Math.min(222, Math.floor(area.width * 0.38)));
    const width = Math.min(area.width, closedWidth + (panel ? panelWidth + 6 : 0));
    const offset = prefs.windowOffset ?? {x: 0, y: 0};
    const x = codex ? Math.min(codex.x + codex.width, area.x + area.width) - closedWidth - 12 + offset.x :
      standalone?.x ?? area.x + area.width - closedWidth - 12;
    const bottom = codex ? Math.min(codex.y + codex.height, area.y + area.height) - 8 + offset.y :
      standalone?.bottom ?? area.y + area.height - 8;
    const next = {
      x: Math.round(Math.max(area.x, Math.min(x, area.x + area.width - width))),
      y: Math.round(Math.max(area.y, Math.min(bottom - height, area.y + area.height - height))),
      width, height
    };
    const before = window.getBounds();
    if (next.width !== before.width || next.height !== before.height) window.setBounds(next);
    else if (next.x !== before.x || next.y !== before.y) window.setPosition(next.x, next.y);
  }

  function hasTarget() {
    return !prefs.followWindow || target.visible;
  }

  let hideTimer;
  function syncVisibility() {
    if (!ready) return;
    if (!prefs.hidden && hasTarget()) {
      clearTimeout(hideTimer);
      hideTimer = null;
      place();
      if (!window.isVisible()) window.showInactive();
    } else if (window.isVisible()) {
      const hide = () => {
        clearTimeout(hideTimer);
        hideTimer = null;
        if (!prefs.hidden && hasTarget()) return;
        window.hide();
        setPassThrough(true);
        drag = null;
        if (prefs.followWindow && !target.visible) resetChatSelection();
      };
      if (prefs.hidden) hide();
      else hideTimer ??= setTimeout(hide, 140);
    }
  }

  function persist() {
    if (standalone) prefs.position = standalone;
    writeJSON(prefsPath, prefs);
  }

  function setPassThrough(ignore) {
    if (passThrough !== ignore) {
      passThrough = ignore;
      window.setIgnoreMouseEvents(ignore, {forward: true});
    }
  }

  window = new BrowserWindow({
    show: false, width: 282, height: 375, transparent: true, frame: false,
    alwaysOnTop: false, skipTaskbar: true, resizable: false, hasShadow: false,
    webPreferences: {preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true}
  });
  window.setIgnoreMouseEvents(true, {forward: true});
  window.webContents.setWindowOpenHandler(() => ({action: 'deny'}));
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.on('did-finish-load', () => {
    ready = true;
    syncVisibility();
    render();
  });
  if (standalone && !Number.isFinite(standalone.bottom)) standalone.bottom = standalone.y + standalone.height;
  window.loadURL('chan://companion/companion/index.html');

  const state = new SessionRouter(next => {
    displayState = next;
    render();
  });
  state.display({attached: prefs.followWindow});
  state.update(true);
  const tick = setInterval(() => {
    state.update();
    if (passThrough || drag) return;
    const point = screen.getCursorScreenPoint();
    const rect = window.getBounds();
    if (point.x < rect.x || point.y < rect.y || point.x >= rect.x + rect.width || point.y >= rect.y + rect.height) {
      setPassThrough(true);
    }
  }, 200);

  function toggleVisibility(focus = false) {
    state.interact();
    if (!prefs.hidden && !focus && hasTarget()) {
      prefs.hidden = true;
    } else {
      prefs.hidden = false;
    }
    syncVisibility();
    if (focus && window.isVisible()) {
      window.show();
      window.focus();
      window.webContents.send('focus-character');
    }
    persist();
  }

  function setFollow(follow) {
    prefs.followWindow = follow;
    state.interact();
    tracker?.stdin.write(follow ? '1\n' : '0\n');
    updateDesktopLifetime();
    resetChatSelection();
    syncVisibility();
    updateTray();
    persist();
    render();
  }

  tray = new Tray(path.join(__dirname, '..', 'assets', 'tray.png'));
  tray.setToolTip('GPT 娘桌面伙伴');
  function updateTray() {
    tray.setContextMenu(Menu.buildFromTemplate([
    {label: '显示 / 隐藏', click: () => toggleVisibility()},
    {label: '键盘互动', click: () => toggleVisibility(true)},
    {label: '设置', click: () => { panel = true; toggleVisibility(true); render(); }},
    {label: '跟随 Codex 窗口', type: 'checkbox', checked: prefs.followWindow, click: item => setFollow(item.checked)},
    {label: '退出', click: () => app.quit()},
    ]));
  }
  updateTray();
  tray.on('double-click', () => toggleVisibility());
  globalShortcut.register('CommandOrControl+Alt+Shift+G', () => toggleVisibility());
  nativeTheme.on('updated', render);
  for (const event of ['display-metrics-changed', 'display-removed']) {
    screen.on(event, () => { syncVisibility(); render(); });
  }

  const runtime = readJSON(path.join(local, 'runtime.json'), {});
  let tracker;
  let trackerRetry;
  let closeTimer;
  let lastNativeActivity = 0;
  let modelReader;
  let modelRequestAt = 0;
  let unreadableSince = 0;
  let uiModel = null;
  let previousApproval = null;
  let index;
  let findThread;
  let quitting = false;
  function updateDesktopLifetime() {
    if (prefs.followWindow && target.open === false) {
      closeTimer ??= setTimeout(() => {
        closeTimer = null;
        if (prefs.followWindow && target.open === false) app.quit();
      }, 1400);
    } else {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  }

  function startTracker() {
    lastNativeActivity = 0;
    const hwnd = window.getNativeWindowHandle().readBigUInt64LE().toString();
    tracker = spawn(runtime.python || 'python.exe',
      ['-u', path.join(__dirname, 'follow-window.py'), '--pet-hwnd', hwnd],
      {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']});
    tracker.stdin.on('error', () => {});
    tracker.stdin.write(prefs.followWindow ? '1\n' : '0\n');
    const lines = createInterface({input: tracker.stdout});
    lines.on('line', line => {
      try {
        const next = JSON.parse(line);
        if (typeof next.visible !== 'boolean') return;
        const previousDisplay = panelWidth;
        if (next.window && target.window && target.window !== next.window) resetChatSelection();
        target = next;
        if (Number.isInteger(next.activity) && next.activity !== lastNativeActivity) {
          lastNativeActivity = next.activity;
          state.interact();
        }
        updateDesktopLifetime();
        if (prefs.followWindow) {
          syncVisibility();
          if (previousDisplay !== panelWidth) render();
        }
      } catch { /* Ignore a malformed tracker record. */ }
    });
    tracker.on('error', () => {});
    tracker.on('close', () => {
      lines.close();
      if (quitting) return;
      target = {visible: false};
      resetChatSelection();
      if (prefs.followWindow) syncVisibility();
      trackerRetry = setTimeout(startTracker, 4000);
    });
  }
  startTracker();

  function resetChatSelection() {
    previousApproval = null;
    unreadableSince = 0;
    uiModel = null;
    chatTitle = "";
    state.display({attached: prefs.followWindow});
    if (panel) render();
  }

  function resolveChat({title, sessionId}) {
    try {
      if (!index) {
        const {DatabaseSync} = require('node:sqlite');
        index = new DatabaseSync(path.join(codexHome, 'state_5.sqlite'), {readOnly: true});
      }
      if (typeof sessionId === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sessionId)) {
        const row = index.prepare('SELECT id FROM threads WHERE id = ? AND agent_role IS NULL').get(sessionId);
        if (row) return row.id;
      }
      if (typeof title !== 'string' || !title || title.length > 1024) return null;
      findThread ??= index.prepare('SELECT id FROM threads WHERE (name = ? OR title = ?) AND agent_role IS NULL LIMIT 2');
      const rows = findThread.all(title, title);
      return rows.length === 1 ? rows[0].id : null;
    } catch {
      return null;
    }
  }

  function pollSelectedModel() {
    if (!prefs.followWindow || !target.visible || !Number.isSafeInteger(target.window)) return;
    if (modelRequestAt) {
      if (Date.now() - modelRequestAt >= 4500) modelReader?.kill();
      return;
    }
    if (!modelReader) {
      modelReader = spawn(path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'selected-model.ps1')],
        {windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']});
      modelReader.stdin.on('error', () => {});
      const lines = createInterface({input: modelReader.stdout});
      lines.on('line', line => {
        modelRequestAt = 0;
        try {
          const selection = JSON.parse(line);
          if (!prefs.followWindow || !target.visible || selection.window !== target.window) return;
          if (typeof selection.model === 'string' && /^gpt-[a-z0-9.-]{1,48}$/.test(selection.model)) {
            unreadableSince = 0;
            uiModel = selection.model;
          } else {
            unreadableSince ||= Date.now();
            if (Date.now() - unreadableSince >= 1800) uiModel = null;
          }
          const session = resolveChat(selection);
          const title = typeof selection.title === 'string' ? selection.title.slice(0, 180) : '';
          const titleChanged = chatTitle !== title;
          chatTitle = title;
          const awaiting = session && selection.approval === true ? session : null;
          const approval = Boolean(awaiting && awaiting === previousApproval);
          previousApproval = awaiting;
          state.display({attached: true, session, model: uiModel, approval, busy: selection.busy === true});
          if (panel && titleChanged) render();
        } catch { resetChatSelection(); }
      });
      modelReader.on('error', () => {});
      modelReader.on('close', () => {
        lines.close();
        modelReader = null;
        modelRequestAt = 0;
        resetChatSelection();
      });
    }
    modelRequestAt = Date.now();
    modelReader.stdin.write(String(target.window) + '\n');
  }
  const modelTick = setInterval(pollSelectedModel, 350);

  ipcMain.on('action', ({sender}, action, argument) => {
    if (sender !== window.webContents) return;
    const {options} = skin();
    switch (action) {
      case 'ready': render(); return;
      case 'hit': if (!drag) setPassThrough(!argument); return;
      case 'interaction': state.interact(); return;
      case 'poke': state.poke(); return;
      case 'panel': panel = !panel; place(); break;
      case 'pin':
        prefs.pinned = !prefs.pinned;
        state.reply(prefs.pinned ? 'pinned' : 'unpinned');
        break;
      case 'hide': toggleVisibility(); return;
      case 'follow': setFollow(Boolean(argument)); return;
      case 'skin':
        if (!['', 'sol', 'astra'].includes(argument)) return;
        options.skin = argument; break;
      case 'size':
        if (!Number.isFinite(argument)) return;
        const size = Math.min(420, Math.max(140, Math.round(argument)));
        if (prefs.size === size) return;
        prefs.size = size;
        if (!panel) place();
        break;
      case 'auto':
        prefs.size = 240;
        standalone = null;
        delete prefs.position;
        delete prefs.windowOffset;
        place(); break;
      case 'drag-start':
        if (!prefs.pinned) {
          const rect = window.getBounds();
          drag = {point: screen.getCursorScreenPoint(), rect, offset: prefs.windowOffset || {x: 0, y: 0}};
        }
        return;
      case 'drag-move': {
        if (!drag) return;
        const point = screen.getCursorScreenPoint();
        const dx = point.x - drag.point.x;
        const dy = point.y - drag.point.y;
        drag.moved = true;
        if (prefs.followWindow) prefs.windowOffset = {x: drag.offset.x + dx, y: drag.offset.y + dy};
        else standalone = {x: drag.rect.x + dx, y: drag.rect.y + dy, bottom: drag.rect.y + drag.rect.height + dy};
        place();
        return;
      }
      case 'drag-end':
        if (drag?.moved) state.reply('moved');
        drag = null;
        break;
      default: return;
    }
    persist();
    render();
  });

  const token = randomBytes(32).toString('hex');
  const server = http.createServer({requestTimeout: 1500}, (req, res) => {
    if (req.method !== 'POST' || req.url !== '/event' || req.headers.authorization !== 'Bearer ' + token) {
      res.writeHead(403).end();
      return;
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', chunk => {
      body += chunk;
      if (body.length > 8192) req.destroy();
    });
    req.on('end', () => {
      try {
        const event = JSON.parse(body);
        if (typeof event.event !== 'string') throw new Error('Invalid event');
        state.event(event);
        res.writeHead(204).end();
      } catch { res.writeHead(400).end(); }
    });
  });

  server.listen(0, '127.0.0.1', () => {
    fs.writeFileSync(path.join(local, 'token'), token);
    fs.writeFileSync(path.join(local, 'port'), String(server.address().port));
    fs.writeFileSync(path.join(local, 'pid'), String(process.pid));
    const requestPath = path.join(local, 'launch-request.json');
    const pending = readJSON(requestPath, null);
    fs.rmSync(requestPath, {force: true});
    if (pending && Date.now() - pending.timestamp < 15_000) state.event(pending);
  });

  app.on('before-quit', () => {
    quitting = true;
    clearTimeout(trackerRetry);
    clearTimeout(closeTimer);
    clearTimeout(hideTimer);
    tracker?.stdin.end();
    clearInterval(modelTick);
    modelReader?.stdin.end();
    index?.close();
    clearInterval(tick);
    globalShortcut.unregisterAll();
    server.close();
    for (const file of ['port', 'token', 'pid']) fs.rmSync(path.join(local, file), {force: true});
    tray.destroy();
  });
}

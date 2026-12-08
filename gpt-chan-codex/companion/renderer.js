'use strict';

const byId = id => document.getElementById(id);
const send = window.companion.action;
const character = byId('character');
const canvas = character.querySelector('canvas');
const context = canvas.getContext('2d', {willReadFrequently: true});
const bubble = byId('bubble');
const stage = byId('stage');
const cache = new Map();
let view;
let sequence = 0;
let drag;
let lastPointer;
let retry;
let painted;

function imageFor(skin, frame) {
  const key = skin + '/' + frame;
  if (!cache.has(key)) {
    const image = new Image();
    image.src = '../assets/' + key + '.webp';
    cache.set(key, image.decode().then(() => image).catch(error => {
      cache.delete(key);
      throw error;
    }));
  }
  return cache.get(key);
}

async function draw() {
  if (!view) return;
  clearTimeout(retry);
  const drawId = ++sequence;
  const {skin, frame, geometry, panel} = view;
  const size = panel ? sizeSlider.valueAsNumber : view.size;
  let image;
  try { image = await imageFor(skin, frame); }
  catch {
    if (drawId === sequence) retry = setTimeout(draw, 600);
    return;
  }
  if (drawId !== sequence) return;
  const {box} = geometry.frames[frame];
  const sourceWidth = box[2] - box[0];
  const sourceHeight = box[3] - box[1];
  const stageWidth = stage.clientWidth;
  const stageHeight = stage.clientHeight;
  const drawnHeight = Math.max(1, Math.min(size, stageHeight - 62, (stageWidth - 8) / view.widestRatio));
  const drawnWidth = drawnHeight * sourceWidth / sourceHeight;
  const top = stageHeight - 12 - drawnHeight;
  Object.assign(character.style, {
    width: drawnWidth + 'px', height: drawnHeight + 'px',
    left: (stageWidth - drawnWidth) / 2 + 'px', top: top + 'px'
  });
  const pixelWidth = Math.ceil(drawnWidth * devicePixelRatio);
  const pixelHeight = Math.ceil(drawnHeight * devicePixelRatio);
  const bitmap = [skin, frame, pixelWidth, pixelHeight].join('/');
  if (bitmap !== painted) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, box[0], box[1], sourceWidth, sourceHeight, 0, 0, pixelWidth, pixelHeight);
    painted = bitmap;
    character.dataset.skin = skin;
    character.dataset.frame = frame;
  }
  bubble.style.fontSize = (panel ? 13 : Math.max(12, Math.min(18, 13 * Math.sqrt(size / 240)))) + 'px';
  bubble.style.left = Math.max(5, (stageWidth - bubble.offsetWidth) / 2) + 'px';
  bubble.style.top = (panel ? 8 : top >= bubble.offsetHeight + 7 ? top - bubble.offsetHeight - 5 : stageHeight - 42) + 'px';
  if (lastPointer) updateHit(lastPointer);
}

function updateHit({clientX, clientY}) {
  if (drag) return;
  const under = document.elementFromPoint(clientX, clientY);
  if (under === character) {
    const bounds = character.getBoundingClientRect();
    const x = Math.floor((clientX - bounds.left) * canvas.width / bounds.width);
    const y = Math.floor((clientY - bounds.top) * canvas.height / bounds.height);
    send('hit', context.getImageData(x, y, 1, 1).data[3] > 20);
  } else {
    send('hit', Boolean(under?.closest('#bar, #panel')));
  }
}

const workStatus = {
  thinking: '思考中', drift: '运行中', tool: '使用工具中', continue: '运行中',
  compact: '整理上下文', compactDone: '运行中', subStart: '运行中', subStop: '运行中',
  confirm: '等待确认', done: '已完成', error: '遇到错误', repeatError: '遇到错误',
  interrupt: '已暂停', interruptTool: '已暂停', quota: '额度暂停', sleep: '休息中',
};
const sizeSlider = byId('size');
const sizeValue = byId('size-value');
const adjustmentKeys = new Set(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown']);
let sizeKeyHeld = false;
let sizePointerHeld = false;
let requestedSize = null;
function updateSizeReadout() { sizeValue.value = sizeSlider.value + ' px'; }
function commitSize() {
  const size = sizeSlider.valueAsNumber;
  if (size === (requestedSize ?? view?.size)) return;
  requestedSize = size;
  send('size', size);
}

window.companion.onView(next => {
  const sizeChanged = view?.size !== next.size;
  view = next;
  if (view.size === requestedSize) requestedSize = null;
  if (sizeChanged && !sizePointerHeld && !sizeKeyHeld && requestedSize === null) {
    sizeSlider.value = view.size;
    updateSizeReadout();
  }
  document.documentElement.classList.toggle('dark', view.dark);
  document.documentElement.dataset.skin = view.skin;
  if (bubble.textContent !== view.message) bubble.textContent = view.message;
  byId('connection-chat').textContent = view.chatTitle || '—';
  byId('connection-signal').textContent = workStatus[view.key] || '待机';
  byId('model').textContent = view.model || (view.mode === 'other' ? '等待模型' : view.mode === 'sol' ? 'Sol' : 'Astra');
  document.documentElement.style.setProperty('--panel-width', view.panelWidth + 'px');
  byId('panel').hidden = !view.panel;
  byId('follow').checked = view.follow;
  byId('settings').setAttribute('aria-expanded', view.panel);
  byId('pin').setAttribute('aria-pressed', view.pinned);
  document.querySelectorAll('[data-skin]').forEach(button => {
    button.setAttribute('aria-pressed', view.override === button.dataset.skin);
  });
  draw();
});
window.companion.onFocus(() => character.focus());
window.addEventListener('resize', draw);
document.addEventListener('mousemove', event => {
  lastPointer = event;
  updateHit(event);
});
for (const type of ['pointerdown', 'wheel', 'keydown']) {
  document.addEventListener(type, event => {
    if (event.isTrusted) send('interaction');
  }, {passive: true});
}
document.addEventListener('mouseleave', () => {
  lastPointer = null;
  if (!drag) send('hit', false);
});
character.addEventListener('pointerdown', event => {
  if (event.button !== 0) return;
  drag = {x: event.screenX, y: event.screenY, moved: false};
  character.dataset.dragging = "";
  character.setPointerCapture(event.pointerId);
  send('drag-start');
});
character.addEventListener('pointermove', event => {
  if (!drag || view.pinned) return;
  if (Math.hypot(event.screenX - drag.x, event.screenY - drag.y) >= 5) drag.moved = true;
  if (drag.moved) send('drag-move');
});
character.addEventListener('pointerup', event => {
  if (!drag) return;
  if (!drag.moved) send('poke');
  drag = null;
  delete character.dataset.dragging;
  send('drag-end');
  updateHit(event);
});
character.addEventListener('lostpointercapture', () => {
  if (!drag) return;
  drag = null;
  delete character.dataset.dragging;
  send('drag-end');
});
character.addEventListener('click', event => { if (event.detail === 0) send('poke'); });
byId('settings').addEventListener('click', () => send('panel'));
for (const button of ['hide', 'pin', 'auto']) byId(button).addEventListener('click', () => send(button));
byId('follow').addEventListener('change', event => send('follow', event.target.checked));
sizeSlider.addEventListener('input', () => {
  updateSizeReadout();
  draw();
});
function syncSizeMotion() {
  stage.toggleAttribute('data-size-adjusting', sizePointerHeld || sizeKeyHeld);
}
sizeSlider.addEventListener('pointerdown', () => {
  sizePointerHeld = true;
  syncSizeMotion();
});
window.addEventListener('pointerup', () => {
  if (!sizePointerHeld) return;
  sizePointerHeld = false;
  syncSizeMotion();
});
window.addEventListener('pointercancel', () => {
  if (!sizePointerHeld) return;
  sizePointerHeld = false;
  syncSizeMotion();
  sizeSlider.value = requestedSize ?? view.size;
  updateSizeReadout();
  draw();
});
sizeSlider.addEventListener('keydown', event => {
  if (!adjustmentKeys.has(event.key) || sizeKeyHeld) return;
  sizeKeyHeld = true;
  syncSizeMotion();
});
sizeSlider.addEventListener('keyup', event => {
  if (!adjustmentKeys.has(event.key)) return;
  sizeKeyHeld = false;
  syncSizeMotion();
  commitSize();
});
sizeSlider.addEventListener('blur', () => {
  if (sizeKeyHeld) {
    sizeKeyHeld = false;
    syncSizeMotion();
    commitSize();
  }
});
sizeSlider.addEventListener('change', () => {
  if (!sizeKeyHeld) commitSize();
});
document.querySelectorAll('[data-skin]').forEach(button => {
  button.addEventListener('click', () => send('skin', button.dataset.skin));
});

send('ready');

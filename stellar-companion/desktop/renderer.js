'use strict';

const byId = id => document.getElementById(id);
const send = window.companion.action;
const character = byId('character');
const canvas = character.querySelector('canvas');
const context = canvas.getContext('2d', {willReadFrequently: true});
const bubble = byId('bubble');
const stage = byId('stage');
const skinButtons = document.querySelectorAll('.skins button[data-skin]');
const sizeInput = byId('size');
const sizeValue = byId('size-value');
const sizeDown = byId('size-down');
const sizeUp = byId('size-up');
const connectionRows = Object.fromEntries(['chat', 'source', 'work', 'result', 'event']
  .map(key => [key, byId('status-' + key)]));
const cache = new Map();
let view;
let sequence = 0;
let drag;
let lastPointer;
let retry;
let painted;
let previewSize;
let scheduledDraw;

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
  const {skin, frame, geometry} = view;
  const size = previewSize ?? view.size;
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
  const bitmap = skin + '/' + frame;
  if (bitmap !== painted) {
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
    context.drawImage(image, box[0], box[1], sourceWidth, sourceHeight, 0, 0, sourceWidth, sourceHeight);
    painted = bitmap;
    character.dataset.skin = skin;
    character.dataset.frame = frame;
  }
  bubble.style.fontSize = Math.max(12, Math.min(18, 13 * Math.sqrt(size / 240))) + 'px';
  bubble.style.left = Math.max(5, (stageWidth - bubble.offsetWidth) / 2) + 'px';
  bubble.style.top = (top >= bubble.offsetHeight + 7 ? top - bubble.offsetHeight - 5 : stageHeight - 42) + 'px';
  if (lastPointer) updateHit(lastPointer);
}

function scheduleDraw() {
  if (scheduledDraw) return;
  scheduledDraw = requestAnimationFrame(() => {
    scheduledDraw = undefined;
    draw();
  });
}

function showSize(value) {
  sizeInput.value = value;
  sizeValue.value = value + ' px';
  sizeDown.disabled = value <= Number(sizeInput.min);
  sizeUp.disabled = value >= Number(sizeInput.max);
}

function commitSize(value) {
  previewSize = value;
  showSize(value);
  scheduleDraw();
  send('size', value);
}

function updateHit({clientX, clientY}) {
  if (drag) return;
  const under = document.elementFromPoint(clientX, clientY);
  if (under === character) {
    const bounds = canvas.getBoundingClientRect();
    const x = Math.floor((clientX - bounds.left) * canvas.width / bounds.width);
    const y = Math.floor((clientY - bounds.top) * canvas.height / bounds.height);
    send('hit', context.getImageData(x, y, 1, 1).data[3] > 20);
  } else {
    send('hit', Boolean(under?.closest('#bar, #panel')));
  }
}

window.companion.onView(next => {
  view = next;
  document.documentElement.classList.toggle('dark', view.dark);
  document.documentElement.dataset.skin = view.skin;
  if (bubble.textContent !== view.message) bubble.textContent = view.message;
  bubble.hidden = !view.message;
  for (const [key, element] of Object.entries(connectionRows)) {
    element.textContent = view.connection?.[key] || '—';
  }
  byId('model').textContent = view.model || 'Gemini 娘';
  document.documentElement.style.setProperty('--panel-width', view.panelWidth + 'px');
  byId('panel').hidden = !view.panel;
  byId('settings').setAttribute('aria-expanded', view.panel);
  byId('pin').setAttribute('aria-pressed', view.pinned);
  if (!view.panel || view.size === previewSize) previewSize = undefined;
  showSize(previewSize ?? view.size);
  skinButtons.forEach(button => {
    button.setAttribute('aria-pressed', view.skin === button.dataset.skin);
  });
  scheduleDraw();
});
window.companion.onFocus(() => character.focus());
window.addEventListener('resize', scheduleDraw);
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
  character.dataset.dragging = '';
  drag = {x: event.screenX, y: event.screenY, moved: false};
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
for (const button of ['hide', 'pin']) byId(button).addEventListener('click', () => send(button));
byId('auto').addEventListener('click', () => { previewSize = undefined; send('auto'); });
const sizeKeys = new Set(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown']);
let adjustingPointer = false;
let adjustingKey = false;
function updateBreathPause() {
  stage.toggleAttribute('data-size-adjusting', adjustingPointer || adjustingKey);
}
sizeInput.addEventListener('pointerdown', () => {
  adjustingPointer = true;
  updateBreathPause();
});
for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, () => {
    if (!adjustingPointer) return;
    adjustingPointer = false;
    updateBreathPause();
  });
}
sizeInput.addEventListener('keydown', event => {
  if (!sizeKeys.has(event.key) || adjustingKey) return;
  adjustingKey = true;
  updateBreathPause();
});
function endSizeKeys() {
  if (!adjustingKey) return;
  adjustingKey = false;
  updateBreathPause();
}
sizeInput.addEventListener('keyup', event => { if (sizeKeys.has(event.key)) endSizeKeys(); });
sizeInput.addEventListener('blur', endSizeKeys);
sizeInput.addEventListener('input', () => {
  previewSize = Number(sizeInput.value);
  showSize(previewSize);
  scheduleDraw();
});
sizeInput.addEventListener('change', () => commitSize(Number(sizeInput.value)));
sizeDown.addEventListener('click', () => commitSize(Number(sizeInput.value) - 1));
sizeUp.addEventListener('click', () => commitSize(Number(sizeInput.value) + 1));
skinButtons.forEach(button => {
  button.addEventListener('click', () => send('skin', button.dataset.skin));
});

send('ready');


// Registrar Service Worker para PWA (Android & Windows)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

const mainCanvas = document.getElementById('mainCanvas');
const ctx = mainCanvas.getContext('2d', { willReadFrequently: true });
const overlayCanvas = document.getElementById('overlayCanvas');
const octx = overlayCanvas.getContext('2d');
const canvasWrapper = document.getElementById('canvasWrapper');
const viewport = document.getElementById('viewport');
const emptyState = document.getElementById('emptyState');

const MAX_UNDO = 300;
let undoStack = [];
let hasImage = false;
let showSemiRed = false;
let pickingColor = false;
let selectedRGB = null;
let selectedFill = { type: 'solid', value: '#ff6a00' };
let aspectRatio = 1;

// Estado de Zoom y Pan (botones + gestos táctiles)
let zoom = 1;
let panX = 0;
let panY = 0;
let isDragging = false;
let dragStartX = 0;
let dragStartY = 0;
let pinchStartDist = 0;
let pinchStartZoom = 1;

// Paleta Metalizada y Texturas
const METAL_PALETTE = [
  { name: 'Oro Metalizado', type: 'gradient', css: 'linear-gradient(135deg,#fff0a6,#d4af37,#8a6600)', colors: ['#fff0a6', '#d4af37', '#8a6600'] },
  { name: 'Plata Cromo', type: 'gradient', css: 'linear-gradient(135deg,#ffffff,#b8c2cc,#5a6570)', colors: ['#ffffff', '#b8c2cc', '#5a6570'] },
  { name: 'Azul Eléctrico', type: 'gradient', css: 'linear-gradient(135deg,#00f0ff,#0077ff,#002b80)', colors: ['#00f0ff', '#0077ff', '#002b80'] },
  { name: 'Naranja Fuego', type: 'gradient', css: 'linear-gradient(135deg,#ffd080,#ff6a00,#a82b00)', colors: ['#ffd080', '#ff6a00', '#a82b00'] },
  { name: 'Cobre Metálico', type: 'gradient', css: 'linear-gradient(135deg,#f7c3a8,#b87333,#5c3010)', colors: ['#f7c3a8', '#b87333', '#5c3010'] },
  { name: 'Rosa Oro', type: 'gradient', css: 'linear-gradient(135deg,#ffe4e1,#e09f96,#8c4a46)', colors: ['#ffe4e1', '#e09f96', '#8c4a46'] },
  { name: 'Esmeralda Metal', type: 'gradient', css: 'linear-gradient(135deg,#80ffea,#00b894,#004d40)', colors: ['#80ffea', '#00b894', '#004d40'] },
  { name: 'Púrpura Cromo', type: 'gradient', css: 'linear-gradient(135deg,#e0b0ff,#8e2de2,#3a0ca3)', colors: ['#e0b0ff', '#8e2de2', '#3a0ca3'] },
  { name: 'Rojo Carmesí', type: 'gradient', css: 'linear-gradient(135deg,#ff8080,#d90429,#59000f)', colors: ['#ff8080', '#d90429', '#59000f'] },
  { name: 'Negro Carbono', type: 'solid', css: '#16191f', value: '#16191f' },
  { name: 'Blanco Puro', type: 'solid', css: '#ffffff', value: '#ffffff' },
  { name: 'Amarillo Neón', type: 'solid', css: '#f5ff00', value: '#f5ff00' }
];

// Construir botones de la paleta
const metalPaletteEl = document.getElementById('metalPalette');
METAL_PALETTE.forEach((item, idx) => {
  const div = document.createElement('div');
  div.className = 'swatch';
  div.style.background = item.css;
  div.title = item.name;
  div.addEventListener('click', () => {
    document.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
    div.classList.add('active');
    selectedFill = item;
    if (item.type === 'solid') {
      document.getElementById('replaceColorInput').value = item.value;
    }
    showToast(`Color seleccionado: ${item.name}`);
  });
  metalPaletteEl.appendChild(div);
});

document.getElementById('replaceColorInput').addEventListener('input', (e) => {
  selectedFill = { type: 'solid', value: e.target.value };
  document.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
});

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => toast.classList.remove('show'), 2600);
}

// Historial Deshacer hasta 300 veces
function saveState() {
  if (!hasImage) return;
  try {
    const snap = {
      w: mainCanvas.width,
      h: mainCanvas.height,
      data: ctx.getImageData(0, 0, mainCanvas.width, mainCanvas.height)
    };
    undoStack.push(snap);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    updateUndoUI();
  } catch (e) {
    // Si la memoria RAM se limita con imágenes gigantes, liberar el más antiguo
    if (undoStack.length > 0) {
      undoStack.shift();
    }
  }
}

function updateUndoUI() {
  document.getElementById('undoCount').textContent = undoStack.length;
  document.getElementById('btnUndo').disabled = undoStack.length === 0;
}

document.getElementById('btnUndo').addEventListener('click', () => {
  if (undoStack.length === 0) return;
  const prev = undoStack.pop();
  mainCanvas.width = prev.w;
  mainCanvas.height = prev.h;
  overlayCanvas.width = prev.w;
  overlayCanvas.height = prev.h;
  ctx.putImageData(prev.data, 0, 0);
  updatePxInfo();
  if (showSemiRed) renderSemiOverlay();
  updateUndoUI();
  showToast('Cambio deshecho');
});

// Cargar Imagen (cualquier formato compatible)
document.getElementById('fileInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      mainCanvas.width = img.width;
      mainCanvas.height = img.height;
      overlayCanvas.width = img.width;
      overlayCanvas.height = img.height;
      ctx.clearRect(0, 0, img.width, img.height);
      ctx.drawImage(img, 0, 0);
      hasImage = true;
      emptyState.style.display = 'none';
      aspectRatio = img.width / img.height;

      const wCm = (img.width / 300) * 2.54;
      const hCm = (img.height / 300) * 2.54;
      document.getElementById('widthCm').value = wCm.toFixed(1);
      document.getElementById('heightCm').value = hCm.toFixed(1);

      undoStack = [];
      updateUndoUI();
      updatePxInfo();
      fitZoom();
      if (showSemiRed) renderSemiOverlay();
      showToast('Imagen cargada correctamente');
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
});

function updatePxInfo() {
  document.getElementById('pxInfo').textContent = `Lienzo: ${mainCanvas.width} × ${mainCanvas.height} px (300 DPI)`;
}

// Sincronizar proporciones en cm
document.getElementById('widthCm').addEventListener('input', (e) => {
  if (document.getElementById('lockRatio').checked && aspectRatio) {
    const w = parseFloat(e.target.value) || 0;
    document.getElementById('heightCm').value = (w / aspectRatio).toFixed(1);
  }
});

document.getElementById('heightCm').addEventListener('input', (e) => {
  if (document.getElementById('lockRatio').checked && aspectRatio) {
    const h = parseFloat(e.target.value) || 0;
    document.getElementById('widthCm').value = (h * aspectRatio).toFixed(1);
  }
});

// Aplicar medidas en cm a 300 DPI
document.getElementById('btnApplySize').addEventListener('click', () => {
  if (!hasImage) return showToast('Primero sube una imagen');
  const wCm = parseFloat(document.getElementById('widthCm').value);
  const hCm = parseFloat(document.getElementById('heightCm').value);
  if (!wCm || !hCm) return;

  const newW = Math.max(1, Math.round((wCm / 2.54) * 300));
  const newH = Math.max(1, Math.round((hCm / 2.54) * 300));

  saveState();
  const temp = document.createElement('canvas');
  temp.width = mainCanvas.width;
  temp.height = mainCanvas.height;
  temp.getContext('2d').drawImage(mainCanvas, 0, 0);

  mainCanvas.width = newW;
  mainCanvas.height = newH;
  overlayCanvas.width = newW;
  overlayCanvas.height = newH;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(temp, 0, 0, newW, newH);

  updatePxInfo();
  fitZoom();
  if (showSemiRed) renderSemiOverlay();
  showToast(`Medidas aplicadas: ${wCm} × ${hCm} cm (300 DPI)`);
});

// Visualización de Semitransparencias en Rojo
document.getElementById('alphaThresh').addEventListener('input', (e) => {
  document.getElementById('alphaThreshVal').textContent = e.target.value;
});

function renderSemiOverlay() {
  octx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);
  if (!showSemiRed || !hasImage) return;

  const src = ctx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
  const out = octx.createImageData(mainCanvas.width, mainCanvas.height);
  const d = src.data;
  const o = out.data;

  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a > 0 && a < 255) {
      o[i] = 255;     // Rojo puro
      o[i + 1] = 0;
      o[i + 2] = 0;
      o[i + 3] = 230;
    }
  }
  octx.putImageData(out, 0, 0);
}

document.getElementById('btnToggleSemi').addEventListener('click', () => {
  if (!hasImage) return showToast('Primero sube una imagen');
  showSemiRed = !showSemiRed;
  document.getElementById('btnToggleSemi').textContent = showSemiRed
    ? '🚫 Ocultar Rojo (Semitransparencias)'
    : '👁 Ver Semitransparencias (Rojo)';
  renderSemiOverlay();
});

// Eliminar Semitransparencias exactas
document.getElementById('btnRemoveSemi').addEventListener('click', () => {
  if (!hasImage) return showToast('Primero sube una imagen');
  saveState();
  const thresh = parseInt(document.getElementById('alphaThresh').value, 10);
  const imgData = ctx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    if (a > 0 && a < 255) {
      d[i + 3] = a >= thresh ? 255 : 0;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  if (showSemiRed) renderSemiOverlay();
  showToast('Semitransparencias eliminadas');
});

// Convertir todas las Semitransparencias en píxeles 100% sólidos
document.getElementById('btnSolidSemi').addEventListener('click', () => {
  if (!hasImage) return showToast('Primero sube una imagen');
  saveState();
  const imgData = ctx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 0 && d[i + 3] < 255) {
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  if (showSemiRed) renderSemiOverlay();
  showToast('Semitransparencias convertidas a sólidas');
});

// Semitonos exactos para DTF
document.getElementById('dotSize').addEventListener('input', (e) => {
  document.getElementById('dotSizeVal').textContent = e.target.value;
});
document.getElementById('dotAngle').addEventListener('input', (e) => {
  document.getElementById('dotAngleVal').textContent = e.target.value;
});

document.getElementById('btnHalftone').addEventListener('click', () => {
  if (!hasImage) return showToast('Primero sube una imagen');
  saveState();
  const step = parseInt(document.getElementById('dotSize').value, 10);
  const w = mainCanvas.width;
  const h = mainCanvas.height;
  const src = ctx.getImageData(0, 0, w, h).data;

  ctx.clearRect(0, 0, w, h);

  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const idx = (Math.min(y + Math.floor(step / 2), h - 1) * w + Math.min(x + Math.floor(step / 2), w - 1)) * 4;
      const r = src[idx];
      const g = src[idx + 1];
      const b = src[idx + 2];
      const a = src[idx + 3];
      if (a < 20) continue;

      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const radius = (step / 2) * Math.max(0.15, (a / 255) * (1 - lum * 0.65));

      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.beginPath();
      ctx.arc(x + step / 2, y + step / 2, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (showSemiRed) renderSemiOverlay();
  showToast('Trama de semitonos aplicada');
});

// Cuentagotas y Selector de Color
document.getElementById('btnPickColor').addEventListener('click', () => {
  if (!hasImage) return showToast('Primero sube una imagen');
  pickingColor = !pickingColor;
  document.getElementById('btnPickColor').textContent = pickingColor
    ? '🎯 Toca un color en la imagen...'
    : '💧 Activar Cuentagotas';
});

mainCanvas.addEventListener('click', (e) => {
  if (!pickingColor || !hasImage) return;
  const rect = mainCanvas.getBoundingClientRect();
  const x = Math.floor(((e.clientX - rect.left) / rect.width) * mainCanvas.width);
  const y = Math.floor(((e.clientY - rect.top) / rect.height) * mainCanvas.height);
  const p = ctx.getImageData(x, y, 1, 1).data;
  selectedRGB = [p[0], p[1], p[2]];
  const hex = '#' + [p[0], p[1], p[2]].map(v => v.toString(16).padStart(2, '0')).join('');
  document.getElementById('pickedSwatch').style.background = hex;
  document.getElementById('pickedHex').textContent = hex.toUpperCase();
  pickingColor = false;
  document.getElementById('btnPickColor').textContent = '💧 Activar Cuentagotas';
  showToast(`Color capturado: ${hex.toUpperCase()}`);
});

document.getElementById('colorTol').addEventListener('input', (e) => {
  document.getElementById('colorTolVal').textContent = e.target.value;
});

function colorMatch(r, g, b, tr, tg, tb, tol) {
  return Math.hypot(r - tr, g - tg, b - tb) <= tol;
}

document.getElementById('btnRemoveColor').addEventListener('click', () => {
  if (!hasImage || !selectedRGB) return showToast('Selecciona primero un color con el cuentagotas');
  saveState();
  const tol = parseInt(document.getElementById('colorTol').value, 10);
  const imgData = ctx.getImageData(0, 0, mainCanvas.width, mainCanvas.height);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 0 && colorMatch(d[i], d[i + 1], d[i + 2], selectedRGB[0], selectedRGB[1], selectedRGB[2], tol)) {
      d[i + 3] = 0;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  if (showSemiRed) renderSemiOverlay();
  showToast('Color eliminado');
});

document.getElementById('btnReplaceColor').addEventListener('click', () => {
  if (!hasImage || !selectedRGB) return showToast('Selecciona primero un color con el cuentagotas');
  saveState();
  const tol = parseInt(document.getElementById('colorTol').value, 10);
  const w = mainCanvas.width;
  const h = mainCanvas.height;
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  // Preparar textura / degradado metalizado si fue elegido
  const fillCanvas = document.createElement('canvas');
  fillCanvas.width = w;
  fillCanvas.height = h;
  const fctx = fillCanvas.getContext('2d');

  if (selectedFill.type === 'gradient') {
    const grad = fctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, selectedFill.colors[0]);
    grad.addColorStop(0.5, selectedFill.colors[1]);
    grad.addColorStop(1, selectedFill.colors[2]);
    fctx.fillStyle = grad;
  } else {
    fctx.fillStyle = selectedFill.value || document.getElementById('replaceColorInput').value;
  }
  fctx.fillRect(0, 0, w, h);
  const fd = fctx.getImageData(0, 0, w, h).data;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 0 && colorMatch(d[i], d[i + 1], d[i + 2], selectedRGB[0], selectedRGB[1], selectedRGB[2], tol)) {
      d[i] = fd[i];
      d[i + 1] = fd[i + 1];
      d[i + 2] = fd[i + 2];
    }
  }
  ctx.putImageData(imgData, 0, 0);
  showToast('Color reemplazado');
});

// Fondo de vista previa
document.getElementById('bgToggle').addEventListener('change', (e) => {
  viewport.className = 'viewport bg-' + e.target.value;
});

// Zoom y Gestos Táctiles
function applyTransform() {
  canvasWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoom})`;
  document.getElementById('zoomLabel').textContent = Math.round(zoom * 100) + '%';
}

function fitZoom() {
  if (!hasImage) return;
  const vw = viewport.clientWidth - 24;
  const vh = viewport.clientHeight - 24;
  zoom = Math.min(vw / mainCanvas.width, vh / mainCanvas.height, 1);
  panX = 0;
  panY = 0;
  applyTransform();
}

document.getElementById('btnZoomIn').addEventListener('click', () => {
  zoom = Math.min(zoom * 1.25, 10);
  applyTransform();
});

document.getElementById('btnZoomOut').addEventListener('click', () => {
  zoom = Math.max(zoom / 1.25, 0.05);
  applyTransform();
});

document.getElementById('btnZoomReset').addEventListener('click', fitZoom);

// Gestos en pantalla táctil (pellizco y arrastre)
viewport.addEventListener('touchstart', (e) => {
  if (e.touches.length === 2) {
    pinchStartDist = Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY
    );
    pinchStartZoom = zoom;
  } else if (e.touches.length === 1 && !pickingColor) {
    isDragging = true;
    dragStartX = e.touches[0].clientX - panX;
    dragStartY = e.touches[0].clientY - panY;
  }
}, { passive: true });

viewport.addEventListener('touchmove', (e) => {
  if (e.touches.length === 2 && pinchStartDist > 0) {
    const dist = Math.hypot(
      e.touches[0].clientX - e.touches[1].clientX,
      e.touches[0].clientY - e.touches[1].clientY
    );
    zoom = Math.min(Math.max(pinchStartZoom * (dist / pinchStartDist), 0.05), 10);
    applyTransform();
  } else if (e.touches.length === 1 && isDragging) {
    panX = e.touches[0].clientX - dragStartX;
    panY = e.touches[0].clientY - dragStartY;
    applyTransform();
  }
}, { passive: true });

viewport.addEventListener('touchend', () => {
  isDragging = false;
  pinchStartDist = 0;
});

// Insertar metadatos reales de 300 DPI (pHYs chunk) en el PNG
function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function add300DpiToPng(buffer) {
  const ppm = Math.round(300 / 0.0254); // 11811 px/metro = 300 DPI
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, 9); // length
  chunk.set([112, 72, 89, 115], 4); // "pHYs"
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1; // metros
  view.setUint32(17, crc32(chunk.slice(4, 17)));

  const src = new Uint8Array(buffer);
  const insertPos = 33; // Después del IHDR
  const out = new Uint8Array(src.length + chunk.length);
  out.set(src.slice(0, insertPos), 0);
  out.set(chunk, insertPos);
  out.set(src.slice(insertPos), insertPos + chunk.length);
  return new Blob([out], { type: 'image/png' });
}

// Descargar PNG 300 DPI compatible con Galería de Android y Windows
document.getElementById('btnDownload').addEventListener('click', () => {
  if (!hasImage) return showToast('Primero sube una imagen');
  mainCanvas.toBlob(async (blob) => {
    const arrBuf = await blob.arrayBuffer();
    const dpiBlob = add300DpiToPng(arrBuf);
    const fileName = `NALDO_DTF_PRO_${Date.now()}.png`;

    // Descarga directa compatible con Android y Windows
    const url = URL.createObjectURL(dpiBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    showToast('Descargado en PNG 300 DPI');
  }, 'image/png');
});

// Copiar correo PayPal
document.getElementById('btnCopyPaypal').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText('arnaldojbg@gmail.com');
    showToast('Correo PayPal copiado: arnaldojbg@gmail.com');
  } catch {
    showToast('arnaldojbg@gmail.com');
  }
});

const DEFAULT_SIZE = 256;

const fileInput = document.getElementById("fileInput");
const sendButton = document.getElementById("sendButton");
const modeInputs = Array.from(document.querySelectorAll("input[name='imageMode']"));
const sizeSelect = document.getElementById("sizeSelect");
const target = document.getElementById("target");
const logEl = document.getElementById("log");

const originalCanvas = document.getElementById("originalCanvas");
const recoveredCanvas = document.getElementById("recoveredCanvas");
const diffCanvas = document.getElementById("diffCanvas");
const constellationCanvas = document.getElementById("constellationCanvas");

const berValue = document.getElementById("berValue");
const byteErrors = document.getElementById("byteErrors");
const bitErrors = document.getElementById("bitErrors");
const elapsedValue = document.getElementById("elapsedValue");
const throughputValue = document.getElementById("throughputValue");
let sourceFile = null;
let payload = null;
let imageMode = "gray";
let imageSize = DEFAULT_SIZE;

function pixelCount() {
  return imageSize * imageSize;
}

function resizeImageCanvases() {
  for (const canvas of [originalCanvas, recoveredCanvas, diffCanvas]) {
    canvas.width = imageSize;
    canvas.height = imageSize;
  }
}

function log(message) {
  const time = new Date().toLocaleTimeString();
  logEl.textContent += `[${time}] ${message}\n`;
  logEl.scrollTop = logEl.scrollHeight;
}

function drawGray(canvas, bytes) {
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(imageSize, imageSize);

  for (let i = 0; i < bytes.length; i++) {
    const v = bytes[i];
    const o = i * 4;
    image.data[o] = v;
    image.data[o + 1] = v;
    image.data[o + 2] = v;
    image.data[o + 3] = 255;
  }

  ctx.putImageData(image, 0, 0);
}

function drawRgb(canvas, bytes) {
  const ctx = canvas.getContext("2d");
  const image = ctx.createImageData(imageSize, imageSize);

  for (let i = 0; i < pixelCount(); i++) {
    const src = i * 3;
    const dst = i * 4;
    image.data[dst] = bytes[src];
    image.data[dst + 1] = bytes[src + 1];
    image.data[dst + 2] = bytes[src + 2];
    image.data[dst + 3] = 255;
  }

  ctx.putImageData(image, 0, 0);
}

function drawPayload(canvas, bytes, mode) {
  if (mode === "rgb") {
    drawRgb(canvas, bytes);
  } else {
    drawGray(canvas, bytes);
  }
}

function drawDiff(original, recovered, mode) {
  const ctx = diffCanvas.getContext("2d");
  const image = ctx.createImageData(imageSize, imageSize);

  for (let i = 0; i < pixelCount(); i++) {
    let d;
    if (mode === "rgb") {
      const o = i * 3;
      d = Math.max(
        Math.abs(original[o] - recovered[o]),
        Math.abs(original[o + 1] - recovered[o + 1]),
        Math.abs(original[o + 2] - recovered[o + 2])
      );
    } else {
      d = Math.abs(original[i] - recovered[i]);
    }

    const o = i * 4;
    image.data[o] = d ? 255 : 0;
    image.data[o + 1] = d ? Math.min(255, d * 4) : 0;
    image.data[o + 2] = 0;
    image.data[o + 3] = 255;
  }

  ctx.putImageData(image, 0, 0);
}

function symbolBits(bytes, symbolIndex) {
  const byteIndex = Math.floor(symbolIndex / 4);
  const pairIndex = symbolIndex % 4;
  const shift = pairIndex * 2;

  return {
    iBit: (bytes[byteIndex] >> shift) & 1,
    qBit: (bytes[byteIndex] >> (shift + 1)) & 1
  };
}

function jitter(seed, span) {
  let x = (seed + 1) * 1103515245 + 12345;
  x = (x >>> 16) & 0x7fff;
  return ((x / 0x7fff) - 0.5) * span;
}

function drawConstellation(bytes, recovered) {
  const canvas = constellationCanvas;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const r = 72;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx, 18);
  ctx.lineTo(cx, h - 18);
  ctx.moveTo(18, cy);
  ctx.lineTo(w - 18, cy);
  ctx.stroke();

  const totalSymbols = bytes.length * 4;
  const maxDots = 12000;
  const step = Math.max(1, Math.floor(totalSymbols / maxDots));
  const counts = [0, 0, 0, 0];
  const errorCounts = [0, 0, 0, 0];

  for (let s = 0; s < totalSymbols; s++) {
    const { iBit, qBit } = symbolBits(bytes, s);
    const recoveredBits = symbolBits(recovered, s);
    const symbol = iBit | (qBit << 1);
    counts[symbol]++;
    if (iBit !== recoveredBits.iBit || qBit !== recoveredBits.qBit) {
      errorCounts[symbol]++;
    }
  }

  for (let s = 0; s < totalSymbols; s += step) {
    const { iBit, qBit } = symbolBits(bytes, s);
    const recoveredBits = symbolBits(recovered, s);
    const x = cx + (iBit ? r : -r) + jitter(s, 18);
    const y = cy - (qBit ? r : -r) + jitter(s + 97, 18);
    const ok = iBit === recoveredBits.iBit && qBit === recoveredBits.qBit;

    ctx.fillStyle = ok ? "rgba(56, 189, 248, 0.42)" : "rgba(248, 113, 113, 0.9)";
    ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
  }

  const labels = [
    { text: "00", x: cx - r - 26, y: cy + r + 26, count: counts[0], errors: errorCounts[0] },
    { text: "01", x: cx + r + 12, y: cy + r + 26, count: counts[1], errors: errorCounts[1] },
    { text: "10", x: cx - r - 26, y: cy - r - 18, count: counts[2], errors: errorCounts[2] },
    { text: "11", x: cx + r + 12, y: cy - r - 18, count: counts[3], errors: errorCounts[3] }
  ];

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "12px Segoe UI, Arial";
  ctx.fillText("I", w - 26, cy - 8);
  ctx.fillText("Q", cx + 8, 22);

  for (const label of labels) {
    ctx.fillStyle = label.errors ? "#f87171" : "#cbd5e1";
    ctx.fillText(`${label.text}: ${label.count}`, label.x, label.y);
  }
}

function popcount8(v) {
  v = v - ((v >> 1) & 0x55);
  v = (v & 0x33) + ((v >> 2) & 0x33);
  return (v + (v >> 4)) & 0x0f;
}

function updateMetrics(original, recovered, elapsedMs) {
  let byteErr = 0;
  let bitErr = 0;

  for (let i = 0; i < original.length; i++) {
    const diff = original[i] ^ recovered[i];
    if (diff) byteErr++;
    bitErr += popcount8(diff);
  }

  const ber = bitErr / (original.length * 8);
  const throughputKbps = (original.length * 8) / elapsedMs;

  berValue.textContent = ber.toExponential(3);
  byteErrors.textContent = String(byteErr);
  bitErrors.textContent = String(bitErr);
  elapsedValue.textContent = `${elapsedMs.toFixed(1)} ms`;
  throughputValue.textContent = `${throughputKbps.toFixed(1)} kbps`;
}

async function loadStatus() {
  const res = await fetch("/api/status");
  const status = await res.json();
  target.textContent = `Zynq TCP target: ${status.boardHost}:${status.boardPort}, image size selectable`;
}

async function imageToPayload(file, mode) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = imageSize;
  canvas.height = imageSize;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, imageSize, imageSize);

  const scale = Math.min(imageSize / bitmap.width, imageSize / bitmap.height);
  const drawW = Math.round(bitmap.width * scale);
  const drawH = Math.round(bitmap.height * scale);
  const dx = Math.floor((imageSize - drawW) / 2);
  const dy = Math.floor((imageSize - drawH) / 2);
  ctx.drawImage(bitmap, dx, dy, drawW, drawH);

  const rgba = ctx.getImageData(0, 0, imageSize, imageSize).data;
  if (mode === "rgb") {
    const rgb = new Uint8Array(pixelCount() * 3);
    for (let i = 0; i < pixelCount(); i++) {
      const src = i * 4;
      const dst = i * 3;
      rgb[dst] = rgba[src];
      rgb[dst + 1] = rgba[src + 1];
      rgb[dst + 2] = rgba[src + 2];
    }
    return rgb;
  }

  const gray = new Uint8Array(pixelCount());
  for (let i = 0; i < pixelCount(); i++) {
    const o = i * 4;
    gray[i] = Math.round(rgba[o] * 0.299 + rgba[o + 1] * 0.587 + rgba[o + 2] * 0.114);
  }

  return gray;
}

async function prepareImage(file) {
  try {
    resizeImageCanvases();
    payload = await imageToPayload(file, imageMode);
    const blank = new Uint8Array(payload.length);
    drawPayload(originalCanvas, payload, imageMode);
    drawPayload(recoveredCanvas, blank, imageMode);
    drawDiff(payload, blank, imageMode);
    drawConstellation(payload, payload);
    sendButton.disabled = false;
    log(`Loaded ${file.name}, converted to ${imageSize}x${imageSize} ${imageMode === "rgb" ? "RGB888" : "grayscale"} (${payload.length} bytes).`);
  } catch (err) {
    log(`Image load failed: ${err.message}`);
  }
}

fileInput.addEventListener("change", async () => {
  sourceFile = fileInput.files[0];
  if (!sourceFile) return;
  await prepareImage(sourceFile);
});

for (const input of modeInputs) {
  input.addEventListener("change", async () => {
    if (!input.checked) return;
    imageMode = input.value;
    log(`Image mode changed to ${imageMode === "rgb" ? "RGB888 color" : "grayscale"}.`);
    if (sourceFile) {
      await prepareImage(sourceFile);
    }
  });
}

sizeSelect.addEventListener("change", async () => {
  imageSize = Number(sizeSelect.value);
  log(`Image size changed to ${imageSize}x${imageSize}.`);
  if (sourceFile) {
    await prepareImage(sourceFile);
  }
});

sendButton.addEventListener("click", async () => {
  if (!payload) return;

  sendButton.disabled = true;
  log(`Sending ${payload.length} bytes through Zynq QPSK TCP bridge...`);

  try {
    const started = performance.now();
    const res = await fetch("/api/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body: payload
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(text);
    }

    const elapsedHeader = Number(res.headers.get("X-QPSK-Elapsed-Ms"));
    const recovered = new Uint8Array(await res.arrayBuffer());
    const elapsedMs = Number.isFinite(elapsedHeader) ? elapsedHeader : performance.now() - started;

    drawPayload(recoveredCanvas, recovered, imageMode);
    drawDiff(payload, recovered, imageMode);
    drawConstellation(payload, recovered);
    updateMetrics(payload, recovered, elapsedMs);
    log(`Received ${recovered.length} bytes in ${elapsedMs.toFixed(1)} ms.`);
  } catch (err) {
    log(`Transfer failed: ${err.message}`);
  } finally {
    sendButton.disabled = false;
  }
});

loadStatus().catch((err) => log(`Status load failed: ${err.message}`));

const captureBtn = document.getElementById("captureBtn");
const streamBtn = document.getElementById("streamBtn");
const targetText = document.getElementById("targetText");
const samplesValue = document.getElementById("samplesValue");
const elapsedValue = document.getElementById("elapsedValue");
const framesValue = document.getElementById("framesValue");
const rampRangeValue = document.getElementById("rampRangeValue");
const triRangeValue = document.getElementById("triRangeValue");
const waveCanvas = document.getElementById("waveCanvas");
const sampleTable = document.getElementById("sampleTable");
const logBox = document.getElementById("logBox");

const ctx = waveCanvas.getContext("2d");

let statusInfo = {
  zynqHost: "--",
  zynqPort: "--",
  sampleWords: 1024
};
let streamSource = null;
let streamStartedAt = 0;
let streamFrames = 0;

function log(message) {
  const time = new Date().toLocaleTimeString();
  logBox.textContent += `[${time}] ${message}\n`;
  logBox.scrollTop = logBox.scrollHeight;
}

function hex(value, width) {
  return `0x${value.toString(16).toUpperCase().padStart(width, "0")}`;
}

function parseCapture(buffer) {
  const view = new DataView(buffer);
  const words = [];
  const ramp = [];
  const tri = [];

  for (let offset = 0; offset + 3 < buffer.byteLength; offset += 4) {
    const raw = view.getUint32(offset, true);
    const rampSample = raw & 0xffff;
    const triSample = (raw >>> 16) & 0xffff;
    words.push(raw);
    ramp.push(rampSample);
    tri.push(triSample);
  }

  return { words, ramp, tri };
}

function base64ToArrayBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return bytes.buffer;
}

function range(values) {
  let min = Infinity;
  let max = -Infinity;

  for (const value of values) {
    if (value < min) {
      min = value;
    }
    if (value > max) {
      max = value;
    }
  }

  return { min, max };
}

function drawGrid(plot) {
  ctx.strokeStyle = "#243047";
  ctx.lineWidth = 1;

  for (let i = 0; i <= 8; i++) {
    const x = plot.x + (plot.w * i) / 8;
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.h);
    ctx.stroke();
  }

  for (let i = 0; i <= 6; i++) {
    const y = plot.y + (plot.h * i) / 6;
    ctx.beginPath();
    ctx.moveTo(plot.x, y);
    ctx.lineTo(plot.x + plot.w, y);
    ctx.stroke();
  }
}

function drawTrace(values, plot, color) {
  if (!values.length) {
    return;
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();

  for (let i = 0; i < values.length; i++) {
    const x = plot.x + (i / (values.length - 1)) * plot.w;
    const normalized = values[i] / 65535;
    const y = plot.y + plot.h - normalized * plot.h;

    if (i === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }

  ctx.stroke();
}

function drawAxes(plot) {
  ctx.fillStyle = "#94a3b8";
  ctx.font = "15px Consolas, monospace";
  ctx.fillText("65535", plot.x - 56, plot.y + 6);
  ctx.fillText("0", plot.x - 22, plot.y + plot.h);
  ctx.fillText(plot.label, plot.x, plot.y - 12);
}

function drawWaveform(ramp, tri) {
  const width = waveCanvas.width;
  const height = waveCanvas.height;
  const targetPlot = {
    x: 70,
    y: 48,
    w: width - 100,
    h: Math.floor((height - 132) / 2),
    label: "PWM Target"
  };
  const adcPlot = {
    x: 70,
    y: targetPlot.y + targetPlot.h + 70,
    w: width - 100,
    h: Math.floor((height - 132) / 2),
    label: "ADC Actual"
  };

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, width, height);

  drawGrid(targetPlot);
  drawTrace(tri, targetPlot, "#f59e0b");
  drawAxes(targetPlot);

  drawGrid(adcPlot);
  drawTrace(ramp, adcPlot, "#06b6d4");
  drawAxes(adcPlot);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "15px Consolas, monospace";
  ctx.fillText("sample index", adcPlot.x + adcPlot.w - 110, adcPlot.y + adcPlot.h + 34);
}

function updateTable(words, ramp, tri) {
  const rows = [];
  const count = Math.min(16, words.length);

  for (let i = 0; i < count; i++) {
    rows.push(
      `<tr><td>${i}</td><td>${hex(words[i], 8)}</td><td>${hex(tri[i], 4)}</td><td>${hex(ramp[i], 4)}</td></tr>`
    );
  }

  sampleTable.innerHTML = rows.join("");
}

function updateStats(parsed, elapsedMs) {
  const rampRange = range(parsed.ramp);
  const triRange = range(parsed.tri);

  samplesValue.textContent = String(parsed.words.length);
  elapsedValue.textContent = `${elapsedMs.toFixed(1)} ms`;
  rampRangeValue.textContent = `${hex(rampRange.min, 4)} / ${hex(rampRange.max, 4)}`;
  triRangeValue.textContent = `${hex(triRange.min, 4)} / ${hex(triRange.max, 4)}`;
}

function renderFrame(buffer, elapsedMs) {
  const parsed = parseCapture(buffer);

  drawWaveform(parsed.ramp, parsed.tri);
  updateTable(parsed.words, parsed.ramp, parsed.tri);
  updateStats(parsed, elapsedMs);
}

async function loadStatus() {
  const res = await fetch("/api/status");
  statusInfo = await res.json();
  targetText.textContent = `Zynq TCP target: ${statusInfo.zynqHost}:${statusInfo.zynqPort}, ${statusInfo.sampleWords} samples`;
  samplesValue.textContent = String(statusInfo.sampleWords);
}

async function capture() {
  captureBtn.disabled = true;
  captureBtn.textContent = "Capturing";

  const started = performance.now();

  try {
    log(`Sending CAP1 to ${statusInfo.zynqHost}:${statusInfo.zynqPort}...`);

    const res = await fetch("/api/capture", { method: "POST" });
    if (!res.ok) {
      const details = await res.json().catch(() => ({}));
      throw new Error(details.error || `HTTP ${res.status}`);
    }

    const buffer = await res.arrayBuffer();
    const elapsedMs = performance.now() - started;

    renderFrame(buffer, elapsedMs);
    framesValue.textContent = "1";

    log(`Received ${buffer.byteLength} bytes.`);
  } catch (error) {
    log(`Capture failed: ${error.message}`);
  } finally {
    captureBtn.disabled = false;
    captureBtn.textContent = "Capture";
  }
}

function stopStream() {
  if (streamSource) {
    streamSource.close();
    streamSource = null;
  }

  streamBtn.textContent = "Stream";
  captureBtn.disabled = false;
  log(`Stream stopped after ${streamFrames} frames.`);
}

function startStream() {
  streamStartedAt = performance.now();
  streamFrames = 0;
  framesValue.textContent = "0";

  captureBtn.disabled = true;
  streamBtn.textContent = "Stop";
  log(`Opening continuous stream from ${statusInfo.zynqHost}:${statusInfo.zynqPort}...`);

  streamSource = new EventSource("/api/stream");

  streamSource.addEventListener("stream-open", (event) => {
    const info = JSON.parse(event.data);
    log(`Stream connected, frame size ${info.captureBytes} bytes.`);
  });

  streamSource.addEventListener("frame", (event) => {
    const message = JSON.parse(event.data);
    const buffer = base64ToArrayBuffer(message.payload);
    const elapsedMs = performance.now() - streamStartedAt;

    streamFrames = message.index + 1;
    framesValue.textContent = String(streamFrames);
    renderFrame(buffer, elapsedMs);
  });

  streamSource.addEventListener("stream-error", (event) => {
    if (event.data) {
      const message = JSON.parse(event.data);
      log(`Stream error: ${message.error}`);
    } else {
      log("Stream connection ended.");
    }
    stopStream();
  });

  streamSource.addEventListener("stream-close", (event) => {
    if (event.data) {
      const message = JSON.parse(event.data);
      log(`Stream closed by server after ${message.frames} frames.`);
    }
    stopStream();
  });

  streamSource.onerror = () => {
    log("Stream connection ended.");
    stopStream();
  };
}

function toggleStream() {
  if (streamSource) {
    stopStream();
  } else {
    startStream();
  }
}

captureBtn.addEventListener("click", capture);
streamBtn.addEventListener("click", toggleStream);

drawWaveform([], []);
loadStatus().catch((error) => {
  log(`Status failed: ${error.message}`);
});

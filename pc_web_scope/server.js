const http = require("http");
const fs = require("fs");
const path = require("path");
const net = require("net");

const HOST = "127.0.0.1";
const PORT = 8081;
const ZYNQ_HOST = process.env.ZYNQ_HOST || "192.168.1.10";
const ZYNQ_PORT = Number(process.env.ZYNQ_PORT || 6002);
const CAPTURE_BYTES = 4096;
const CAPTURE_COMMAND = Buffer.from("CAP1", "ascii");
const STREAM_COMMAND = Buffer.from("STRM", "ascii");
const STREAM_DISPLAY_INTERVAL_MS = 33;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon"
};

function sendJson(res, status, body) {
  const payload = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": payload.length
  });
  res.end(payload);
}

function captureFromZynq() {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    const chunks = [];
    let received = 0;
    let settled = false;

    function finishWithError(error) {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      reject(error);
    }

    socket.setTimeout(10000);

    socket.on("connect", () => {
      socket.write(CAPTURE_COMMAND);
    });

    socket.on("data", (chunk) => {
      if (settled) {
        return;
      }

      chunks.push(chunk);
      received += chunk.length;

      if (received >= CAPTURE_BYTES) {
        settled = true;
        const data = Buffer.concat(chunks, received).subarray(0, CAPTURE_BYTES);
        socket.end();
        resolve(data);
      }
    });

    socket.on("timeout", () => {
      finishWithError(new Error(`Timed out after receiving ${received}/${CAPTURE_BYTES} bytes`));
    });

    socket.on("error", (error) => {
      finishWithError(error);
    });

    socket.on("close", () => {
      if (!settled) {
        finishWithError(new Error(`Connection closed after receiving ${received}/${CAPTURE_BYTES} bytes`));
      }
    });

    socket.connect(ZYNQ_PORT, ZYNQ_HOST);
  });
}

function streamFromZynq(req, res) {
  const socket = new net.Socket();
  let frameBuffer = Buffer.alloc(0);
  let frameIndex = 0;
  let displayFrameIndex = 0;
  let lastDisplayMs = 0;
  const started = Date.now();
  let clientClosed = false;

  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.write(`event: stream-open\ndata: ${JSON.stringify({
    zynqHost: ZYNQ_HOST,
    zynqPort: ZYNQ_PORT,
    captureBytes: CAPTURE_BYTES
  })}\n\n`);

  function sendEvent(event, payload) {
    if (clientClosed || res.destroyed || res.writableEnded) {
      return;
    }
    res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  }

  function closeSocket() {
    clientClosed = true;
    socket.destroy();
  }

  res.on("error", closeSocket);
  req.on("close", closeSocket);

  socket.setTimeout(30000);

  socket.on("connect", () => {
    socket.write(STREAM_COMMAND);
  });

  socket.on("data", (chunk) => {
    frameBuffer = Buffer.concat([frameBuffer, chunk]);

    while (frameBuffer.length >= CAPTURE_BYTES) {
      const frame = frameBuffer.subarray(0, CAPTURE_BYTES);
      const now = Date.now();
      frameBuffer = frameBuffer.subarray(CAPTURE_BYTES);

      if (now - lastDisplayMs >= STREAM_DISPLAY_INTERVAL_MS) {
        sendEvent("frame", {
          index: displayFrameIndex,
          rawIndex: frameIndex,
          elapsedMs: now - started,
          payload: frame.toString("base64")
        });
        displayFrameIndex += 1;
        lastDisplayMs = now;
      }

      frameIndex += 1;
    }
  });

  socket.on("timeout", () => {
    sendEvent("stream-error", { error: "Zynq stream timeout" });
    if (!clientClosed && !res.writableEnded) {
      res.end();
    }
    socket.destroy();
  });

  socket.on("error", (error) => {
    sendEvent("stream-error", { error: error.message });
    if (!clientClosed && !res.writableEnded) {
      res.end();
    }
  });

  socket.on("close", () => {
    sendEvent("stream-close", { frames: displayFrameIndex, rawFrames: frameIndex });
    if (!clientClosed && !res.writableEnded) {
      res.end();
    }
  });

  socket.connect(ZYNQ_PORT, ZYNQ_HOST);
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const pathname = url.pathname === "/" ? "/index.html" : url.pathname;
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const filePath = path.join(__dirname, safePath);

  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500);
      res.end(error.code === "ENOENT" ? "Not Found" : "Server Error");
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Content-Length": data.length
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/api/status") {
    sendJson(res, 200, {
      zynqHost: ZYNQ_HOST,
      zynqPort: ZYNQ_PORT,
      captureBytes: CAPTURE_BYTES,
      sampleWords: CAPTURE_BYTES / 4
    });
    return;
  }

  if (req.method === "POST" && req.url === "/api/capture") {
    const started = Date.now();
    try {
      const data = await captureFromZynq();
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": data.length,
        "X-Capture-Bytes": String(data.length),
        "X-Elapsed-Ms": String(Date.now() - started)
      });
      res.end(data);
    } catch (error) {
      sendJson(res, 502, {
        error: error.message,
        zynqHost: ZYNQ_HOST,
        zynqPort: ZYNQ_PORT
      });
    }
    return;
  }

  if (req.method === "GET" && req.url === "/api/stream") {
    streamFromZynq(req, res);
    return;
  }

  if (req.method === "GET") {
    serveStatic(req, res);
    return;
  }

  res.writeHead(405);
  res.end("Method Not Allowed");
});

server.listen(PORT, HOST, () => {
  console.log(`Zynq Web Scope: http://${HOST}:${PORT}`);
  console.log(`TCP target: ${ZYNQ_HOST}:${ZYNQ_PORT}`);
});

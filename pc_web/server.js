const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const HTTP_HOST = "127.0.0.1";
const HTTP_PORT = 8080;
const BOARD_HOST = process.env.QPSK_BOARD_HOST || "192.168.1.10";
const BOARD_PORT = Number(process.env.QPSK_BOARD_PORT || 6001);
const MAX_PAYLOAD = 2 * 1024 * 1024;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".ico": "image/x-icon"
};

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;

    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_PAYLOAD) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendBoardPayload(payload) {
  return new Promise((resolve, reject) => {
    const client = new net.Socket();
    const chunks = [];
    let received = 0;
    const startedAt = process.hrtime.bigint();

    const timer = setTimeout(() => {
      client.destroy();
      reject(new Error("Timed out waiting for board response"));
    }, 30000);

    client.on("connect", () => {
      client.write(payload);
    });

    client.on("data", (chunk) => {
      chunks.push(chunk);
      received += chunk.length;
      if (received >= payload.length) {
        clearTimeout(timer);
        const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
        client.end();
        resolve({
          data: Buffer.concat(chunks, received).subarray(0, payload.length),
          elapsedMs
        });
      }
    });

    client.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });

    client.on("close", () => {
      if (received < payload.length) {
        clearTimeout(timer);
        reject(new Error(`Connection closed after ${received}/${payload.length} bytes`));
      }
    });

    client.connect(BOARD_PORT, BOARD_HOST);
  });
}

function serveStatic(req, res, pathname) {
  const filePath = pathname === "/"
    ? path.join(__dirname, "index.html")
    : path.join(__dirname, pathname);

  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const ext = path.extname(filePath);
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (req.method === "GET" && url.pathname === "/api/status") {
      sendJson(res, 200, {
        boardHost: BOARD_HOST,
        boardPort: BOARD_PORT,
        sizes: [128, 256, 512],
        defaultSize: 256
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/transfer") {
      const payload = await readRequestBody(req);
      if (payload.length === 0) {
        sendJson(res, 400, { error: "Empty payload" });
        return;
      }

      const result = await sendBoardPayload(payload);
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": result.data.length,
        "X-QPSK-Elapsed-Ms": result.elapsedMs.toFixed(3),
        "Cache-Control": "no-store"
      });
      res.end(result.data);
      return;
    }

    if (req.method === "GET") {
      serveStatic(req, res, decodeURIComponent(url.pathname));
      return;
    }

    res.writeHead(405);
    res.end("Method not allowed");
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(HTTP_PORT, HTTP_HOST, () => {
  console.log(`QPSK image viewer: http://${HTTP_HOST}:${HTTP_PORT}`);
  console.log(`Board TCP target: ${BOARD_HOST}:${BOARD_PORT}`);
});

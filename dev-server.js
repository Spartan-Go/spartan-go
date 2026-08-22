// Optional LOCAL dev server (you don't need this on Netlify — it's just for
// testing the live calendar sync on your machine without the Netlify CLI).
//
//   node dev-server.js   →   http://localhost:4180
//
// It serves the static site AND runs netlify/functions/calendar.js, so the
// app's "Update" button and live sync work locally just like on Netlify.
const http = require("http");
const fs = require("fs");
const path = require("path");
const url = require("url");

const ROOT = __dirname;
const PORT = 4180;
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon", ".webmanifest": "application/manifest+json" };
const calendar = require("./netlify/functions/calendar.js");
const summary = require("./netlify/functions/summary.js");
const ask = require("./netlify/functions/ask.js");

http.createServer(async (req, res) => {
  const u = url.parse(req.url, true);
  if (u.pathname === "/.netlify/functions/ask") {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", async () => {
      try {
        const r = await ask.handler({ body, queryStringParameters: u.query });
        res.writeHead(r.statusCode || 200, r.headers || {});
        res.end(r.body);
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(e) }));
      }
    });
    return;
  }
  if (u.pathname === "/.netlify/functions/summary") {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", async () => {
      try {
        const r = await summary.handler({ body, queryStringParameters: u.query });
        res.writeHead(r.statusCode || 200, r.headers || {});
        res.end(r.body);
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: String(e) }));
      }
    });
    return;
  }
  if (u.pathname === "/.netlify/functions/calendar") {
    try {
      const r = await calendar.handler({ queryStringParameters: u.query });
      res.writeHead(r.statusCode || 200, r.headers || { "Content-Type": "application/json" });
      res.end(r.body);
    } catch (e) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: String(e) }));
    }
    return;
  }
  let p = decodeURIComponent(u.pathname);
  if (p === "/" || p === "") p = "/index.html";
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end("forbidden"); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
}).listen(PORT, () => console.log("Spartan Go dev server: http://localhost:" + PORT));

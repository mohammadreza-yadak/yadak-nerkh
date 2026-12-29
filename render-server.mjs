import http from "node:http";
import worker from "./cloudflare-worker/worker.js";

const PORT = Number(process.env.PORT || 3000);
const LIVE_SITE_URL = "https://mohammadreza-yadak.github.io/yadak-nerkh/";

const server = http.createServer(async (req, res) => {
  try {
    const host = req.headers.host || `localhost:${PORT}`;
    const reqUrl = new URL(req.url || "/", `http://${host}`);

    if (reqUrl.pathname === "/" && !reqUrl.searchParams.has("q") && req.headers.accept?.includes("text/html")) {
      res.writeHead(302, { Location: LIVE_SITE_URL });
      res.end();
      return;
    }

    const webRequest = new Request(reqUrl.toString(), {
      method: req.method || "GET",
      headers: Object.entries(req.headers).reduce((acc, [k, v]) => {
        if (typeof v === "string") acc[k] = v;
        else if (Array.isArray(v)) acc[k] = v.join(", ");
        return acc;
      }, {}),
    });

    const webResponse = await worker.fetch(webRequest);
    const headersObj = {};
    webResponse.headers.forEach((value, key) => {
      headersObj[key] = value;
    });

    res.writeHead(webResponse.status, headersObj);
    const body = await webResponse.text();
    res.end(body);
  } catch (err) {
    res.writeHead(500, {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
    });
    res.end(
      JSON.stringify({
        ok: false,
        error: err instanceof Error ? err.message : "خطای داخلی سرور",
      })
    );
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Yadak Nerkh Render API listening on 0.0.0.0:${PORT}`);
});

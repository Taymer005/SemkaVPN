import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";
import { adminRequestSecurity, createVlessCors, requestLogger, securityHeaders, vlessRateLimit } from "./httpSecurity";
import { getVlessAutoServer, getVlessRuntimeStatus, getVlessSubscription, shutdownVlessRefreshRuntime, startVlessRefreshRuntime } from "../vless/runtime";

async function startServer() {
  const app = express();
  const server = createServer(app);
  app.disable("x-powered-by");
  app.use(securityHeaders);
  app.use(requestLogger);
  const vlessCors = createVlessCors({ origin: process.env.SEMKAVPN_CORS_ORIGIN });
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok", uptime: process.uptime(), timestamp: new Date().toISOString() }));
  app.use("/api/vless", vlessRateLimit, vlessCors);
  app.use("/sub/auto", vlessRateLimit, vlessCors);
  app.get("/api/vless/status", (_req, res) => {
    res.set("Cache-Control", "no-store").json(getVlessRuntimeStatus());
  });
  app.get("/api/vless/auto", (_req, res) => {
    const selected = getVlessAutoServer();
    if (!selected) {
      res.set("Cache-Control", "no-store").status(503).json({
        error: "No verified VLESS nodes are currently available",
        status: getVlessRuntimeStatus(),
      });
      return;
    }
    res.set("Cache-Control", "no-store").json(selected);
  });
  app.get("/sub/auto", (_req, res) => {
    const subscription = getVlessSubscription();
    if (!subscription) {
      res.set("Cache-Control", "no-store").status(503).type("text/plain").send("No verified VLESS nodes are currently available.");
      return;
    }
    res.set("Cache-Control", "no-store").type("text/plain").send(subscription);
  });
  app.get("/manus-routes.json", (_req, res) => res.json({
    routes: [
      { path: "/", title: "Overview" },
      { path: "/connections", title: "My connections" },
      { path: "/servers", title: "Servers" },
      { path: "/payments", title: "Payments" },
      { path: "/profile", title: "Profile" },
      { path: "/admin", title: "Admin" },
    ],
  }));
  app.get("/api/platform/config.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript());
  });
  registerOAuthRoutes(app);
  // tRPC API
  app.use("/api/trpc/vlessAdmin", vlessRateLimit, adminRequestSecurity);
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  const host = process.env.HOST?.trim() || "0.0.0.0";
  const refreshMinutes = Number(process.env.SEMKAVPN_VLESS_REFRESH_MINUTES ?? "60");
  if (!Number.isInteger(refreshMinutes) || refreshMinutes < 1 || refreshMinutes > 1440) {
    throw new Error("SEMKAVPN_VLESS_REFRESH_MINUTES must be an integer from 1 to 1440");
  }
  startVlessRefreshRuntime(refreshMinutes);
  server.on("error", error => { console.error("Server failed:", error.message); process.exit(1); });
  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceExit = setTimeout(() => process.exit(1), 5_000);
    forceExit.unref();
    void (async () => {
      await shutdownVlessRefreshRuntime();
      server.close(() => {
        clearTimeout(forceExit);
        process.exit(0);
      });
    })();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  server.listen(port, host, () => console.log(`Server listening on ${host}:${port}`));
}

startServer().catch(error => { console.error(error); process.exit(1); });

import { spawn } from "node:child_process";

const processes = [
  spawn("node", ["services/tcm-api/server.mjs"], {
    stdio: "inherit",
    env: process.env,
  }),
  spawn("node", ["node_modules/next/dist/bin/next", "dev", "--turbopack", "-p", "20020"], {
    stdio: "inherit",
    env: { ...process.env, NODE_ENV: "development" },
  }),
];

let closing = false;
function shutdown(signal = "SIGTERM") {
  if (closing) return;
  closing = true;
  processes.forEach((child) => {
    if (!child.killed) child.kill(signal);
  });
}

processes.forEach((child) => {
  child.on("exit", (code) => {
    if (!closing) {
      shutdown();
      process.exitCode = code ?? 1;
    }
  });
});

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

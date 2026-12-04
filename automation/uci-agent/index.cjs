#!/usr/bin/env node
const fs = require("fs");
const path = require("path");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return;
  }
  const content = fs.readFileSync(filePath, "utf-8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const sep = trimmed.indexOf("=");
    if (sep <= 0) {
      continue;
    }
    const key = trimmed.slice(0, sep).trim();
    const value = trimmed.slice(sep + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.resolve(process.cwd(), ".env.uci-agent"));

const { config } = require("./config.cjs");
const { createLogger } = require("./logger.cjs");
const { runAgentCycle } = require("./agent.cjs");

const logger = createLogger(config.logLevel);

function parseMode(args) {
  if (args.includes("--watch")) {
    return "watch";
  }
  return "once";
}

function readOptionValue(args, name) {
  const inline = args.find((arg) => arg.startsWith(`${name}=`));
  if (inline) {
    return inline.slice(name.length + 1);
  }
  const index = args.indexOf(name);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith("--") ? args[index + 1] : "";
}

// Opciones de ejecucion:
//   --dry-run         consulta fuentes y evalua, sin correo, sin paquetes y sin guardar estado.
//                     Con --output escribe alli el listado, el historico y un informe; sin
//                     --output no escribe archivos.
//   --output <dir>    carpeta para el informe del ciclo (uci-cycle-report.json).
//   --refresh-today   recalcula el listado del dia aunque ya exista uno publicado hoy.
//   --reset-history   reinicia el historico publico con el listado resultante.
function parseRunOptions(args) {
  const outputDir = readOptionValue(args, "--output");
  return {
    dryRun: args.includes("--dry-run"),
    forceRefresh: args.includes("--refresh-today"),
    resetHistory: args.includes("--reset-history"),
    outputDir: outputDir ? path.resolve(process.cwd(), outputDir) : "",
  };
}

const runOptions = parseRunOptions(process.argv.slice(2));

async function runOnce() {
  try {
    const result = await runAgentCycle(config, logger, runOptions);
    logger.info("Resumen del ciclo UCI-F.", result);
  } catch (error) {
    logger.error("Ejecucion fallida del agente UCI-F.", { error: error.message });
    process.exitCode = 1;
  }
}

async function runWatch() {
  logger.info("Modo recurrente activado.", {
    intervalMinutes: config.scanIntervalMinutes,
    transport: config.transport,
    notifyEmail: config.notifyEmail,
  });

  await runOnce();

  const intervalMs = Math.max(1, config.scanIntervalMinutes) * 60 * 1000;
  setInterval(async () => {
    await runOnce();
  }, intervalMs);
}

async function main() {
  const mode = parseMode(process.argv.slice(2));
  if (mode === "watch") {
    await runWatch();
    return;
  }
  await runOnce();
}

main();

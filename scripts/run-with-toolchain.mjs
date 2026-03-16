import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getToolchainEnv } from "./toolchain-env.mjs";

const [command, ...args] = process.argv.slice(2);

if (!command) {
  console.error("缺少要执行的命令。");
  process.exit(1);
}

function quoteWindowsArg(value) {
  if (value.length === 0) {
    return '""';
  }

  if (!/[\s"]/u.test(value)) {
    return value;
  }

  return `"${value.replace(/(\\*)"/g, "$1$1\\\"").replace(/(\\+)$/g, "$1$1")}"`;
}

const env = getToolchainEnv(process.env);
const defaultSigningKeyPath = path.join(process.cwd(), ".tauri", "commanddeck.key");
const defaultSigningPasswordPath = path.join(process.cwd(), ".tauri", "commanddeck.key.password");

if (!env.TAURI_SIGNING_PRIVATE_KEY && fs.existsSync(defaultSigningKeyPath)) {
  env.TAURI_SIGNING_PRIVATE_KEY = fs.readFileSync(defaultSigningKeyPath, "utf8");
}

if (!env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD && fs.existsSync(defaultSigningPasswordPath)) {
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = fs.readFileSync(defaultSigningPasswordPath, "utf8").trimEnd();
}


const child =
  process.platform === "win32"
    ? spawn(
        process.env.ComSpec ?? "cmd.exe",
        [
          "/d",
          "/s",
          "/c",
          [command, ...args].map(quoteWindowsArg).join(" "),
        ],
        {
          stdio: "inherit",
          shell: false,
          env,
        },
      )
    : spawn(command, args, {
        stdio: "inherit",
        shell: false,
        env,
      });

child.on("exit", (code) => {
  process.exit(code ?? 1);
});

child.on("error", (error) => {
  console.error(`命令执行失败：${error.message}`);
  process.exit(1);
});

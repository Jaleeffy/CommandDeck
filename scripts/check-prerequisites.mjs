import os from "node:os";
import { spawnSync } from "node:child_process";
import { getDefaultCargoExecutable, getToolchainEnv } from "./toolchain-env.mjs";

const platform = os.platform();

const baseChecks = [
  { name: "Node.js", command: "node", args: ["--version"], required: true },
  { name: "npm", command: "npm", args: ["--version"], required: true },
  { name: "Rust", command: "rustc", args: ["--version"], required: true },
  { name: "Cargo", command: "cargo", args: ["--version"], required: true },
];

const platformChecks =
  platform === "win32"
    ? [
        {
          name: "MSVC linker",
          command: "where.exe",
          args: ["link"],
          required: true,
          hint:
            "未检测到 link.exe。请安装 Visual Studio 2022 Build Tools，并勾选“使用 C++ 的桌面开发”；若已安装，请重新打开终端或使用 Developer PowerShell / vcvars64.bat 后再执行构建。",
        },
      ]
    : [];

const checks = [...baseChecks, ...platformChecks];
const toolchainEnv = getToolchainEnv(process.env);

function resolveInvocation(command, args) {
  if (platform === "win32" && command === "npm") {
    return {
      command: process.env.ComSpec ?? "cmd.exe",
      args: ["/d", "/c", "npm", ...args],
    };
  }

  return {
    command: getDefaultCargoExecutable(command) ?? command,
    args,
  };
}

const results = checks.map((item) => {
  const invocation = resolveInvocation(item.command, item.args);

  const result = spawnSync(invocation.command, invocation.args, {
    encoding: "utf8",
    shell: false,
    env: toolchainEnv,
  });

  const success = result.status === 0;
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();

  return {
    ...item,
    success,
    output: output || "未检测到",
    error: result.error?.message,
    hint: item.hint,
    resolvedCommand: invocation.command,
  };
});

console.log("Tauri 开发环境检查");
console.log("====================");

for (const item of results) {
  const icon = item.success ? "✅" : item.required ? "❌" : "⚠️";
  console.log(`${icon} ${item.name}: ${item.output}`);
  if (
    item.success &&
    ["rustc", "cargo"].includes(item.command) &&
    item.command !== item.resolvedCommand
  ) {
    console.log(`   已从默认 Cargo 目录检测：${item.resolvedCommand}`);
  }
  if (item.error) {
    console.log(`   ${item.error}`);
  }
  if (!item.success && item.hint) {
    console.log(`   ${item.hint}`);
  }
}

console.log("");
console.log("平台提示");
console.log("--------");

switch (platform) {
  case "win32":
    console.log("- Windows 需安装 WebView2 Runtime");
    console.log("- Windows 需提供 MSVC 工具链；可用 where link 验证 link.exe 是否可用");
    console.log("- 建议安装 Visual Studio 2022 Build Tools，并勾选“使用 C++ 的桌面开发”");
    break;
  case "darwin":
    console.log("- macOS 需安装 Xcode Command Line Tools");
    console.log("- macOS 打包需在 macOS 本机执行");
    break;
  default:
    console.log("- 如需桌面打包，请按 Tauri 官方文档安装对应系统依赖");
    break;
}

const missingRequired = results.filter((item) => item.required && !item.success);

if (missingRequired.length > 0) {
  console.log("");
  console.error("缺少必要依赖，无法继续 Tauri 桌面开发/打包。");
  for (const item of missingRequired) {
    console.error(`- ${item.name}`);
  }
  process.exit(1);
}

console.log("");
console.log("环境检查通过，可继续执行 npm run tauri dev / npm run tauri build");

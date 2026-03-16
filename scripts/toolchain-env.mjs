import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const isWindows = process.platform === "win32";
const executableSuffix = isWindows ? ".exe" : "";
let cachedToolchainEnv = null;

export function getDefaultCargoBinDir() {
  return path.join(os.homedir(), ".cargo", "bin");
}

export function getDefaultCargoExecutable(command) {
  if (!["rustc", "cargo"].includes(command)) {
    return null;
  }

  const executablePath = path.join(
    getDefaultCargoBinDir(),
    `${command}${executableSuffix}`,
  );

  return fs.existsSync(executablePath) ? executablePath : null;
}

function dedupePathEntries(entries) {
  const seen = new Set();
  const result = [];

  for (const entry of entries.filter(Boolean)) {
    const normalized = isWindows ? entry.toLowerCase() : entry;
    if (seen.has(normalized)) {
      continue;
    }

    seen.add(normalized);
    result.push(entry);
  }

  return result;
}

function getVisualStudioVcvarsCandidates() {
  if (!isWindows) {
    return [];
  }

  const years = ["2022", "2019"];
  const editions = ["BuildTools", "Community", "Professional", "Enterprise", "Preview"];
  const roots = [
    "C:/Program Files/Microsoft Visual Studio",
    "C:/Program Files (x86)/Microsoft Visual Studio",
  ];

  const candidates = [];

  for (const root of roots) {
    for (const year of years) {
      for (const edition of editions) {
        candidates.push(
          path.win32.normalize(
            path.join(root, year, edition, "VC", "Auxiliary", "Build", "vcvars64.bat"),
          ),
        );
      }
    }
  }

  return candidates.filter((candidate) => fs.existsSync(candidate));
}

function getVisualStudioVcvarsPath() {
  if (!isWindows) {
    return null;
  }

  const vswherePath =
    "C:/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe";

  if (fs.existsSync(vswherePath)) {
    const result = spawnSync(
      vswherePath,
      [
        "-latest",
        "-products",
        "*",
        "-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
        "-property",
        "installationPath",
      ],
      {
        encoding: "utf8",
        windowsHide: true,
      },
    );

    if (result.status === 0) {
      const installationPath = result.stdout.trim();
      if (installationPath) {
        const vcvarsPath = path.join(
          installationPath,
          "VC",
          "Auxiliary",
          "Build",
          "vcvars64.bat",
        );

        if (fs.existsSync(vcvarsPath)) {
          return path.win32.normalize(vcvarsPath);
        }
      }
    }
  }

  return getVisualStudioVcvarsCandidates()[0] ?? null;
}

function parseWindowsEnvOutput(output) {
  const env = {};

  for (const line of output.split(/\r?\n/u)) {
    const separatorIndex = line.indexOf("=");
    if (separatorIndex <= 0) {
      continue;
    }

    const key = line.slice(0, separatorIndex);
    const value = line.slice(separatorIndex + 1);
    env[key] = value;
  }

  return env;
}

function getWindowsVisualStudioEnv() {
  const vcvarsPath = getVisualStudioVcvarsPath();

  if (!vcvarsPath) {
    return {};
  }

  const tempScriptPath = path.join(
    os.tmpdir(),
    `commanddeck-vcvars-${process.pid}-${Date.now()}.cmd`,
  );

  fs.writeFileSync(
    tempScriptPath,
    [
      "@echo off",
      `call "${path.win32.normalize(vcvarsPath)}" >nul`,
      "if errorlevel 1 exit /b 1",
      "set",
      "",
    ].join("\r\n"),
    "ascii",
  );

  const result = spawnSync(process.env.ComSpec ?? "cmd.exe", ["/d", "/c", tempScriptPath], {
    encoding: "utf8",
    windowsHide: true,
  });

  fs.rmSync(tempScriptPath, { force: true });

  if (result.status !== 0) {
    return {};
  }

  return parseWindowsEnvOutput(result.stdout);
}

export function getToolchainEnv(baseEnv = process.env) {
  if (cachedToolchainEnv) {
    return {
      ...baseEnv,
      ...cachedToolchainEnv,
      PATH: buildPathWithToolchain(baseEnv.PATH ?? ""),
    };
  }

  const windowsToolchainEnv = isWindows ? getWindowsVisualStudioEnv() : {};
  cachedToolchainEnv = windowsToolchainEnv;

  return {
    ...baseEnv,
    ...windowsToolchainEnv,
    PATH: buildPathWithToolchain(baseEnv.PATH ?? "", windowsToolchainEnv.PATH),
  };
}

export function buildPathWithToolchain(
  existingPath = process.env.PATH ?? "",
  toolchainPath = "",
) {
  const cargoBinDir = getDefaultCargoBinDir();
  const mergedEntries = dedupePathEntries([
    ...(toolchainPath ? toolchainPath.split(path.delimiter) : []),
    ...(existingPath ? existingPath.split(path.delimiter) : []),
    ...(fs.existsSync(cargoBinDir) ? [cargoBinDir] : []),
  ]);

  return mergedEntries.join(path.delimiter);
}

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const bundleRoot = path.join(root, "src-tauri", "target", "release", "bundle");
const platform = os.platform();
const packageJsonPath = path.join(root, "package.json");
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
const currentVersion = packageJson.version;

function walkFiles(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }

  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath));
    } else {
      files.push(fullPath);
    }
  }

  return files;
}

function toRelative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

function createExpectation(name, passed, detail) {
  return { name, passed, detail };
}

const allBundleFiles = walkFiles(bundleRoot);
const windowsArtifacts = allBundleFiles.filter((filePath) => /\.(msi|exe)$/i.test(filePath));
const macArtifacts = allBundleFiles.filter((filePath) => /\.(dmg)$/i.test(filePath) || /(?:^|[\\/]).+\.app(?:[\\/]|$)/i.test(filePath));
const currentWindowsArtifacts = windowsArtifacts.filter((filePath) => path.basename(filePath).includes(currentVersion));
const currentMacArtifacts = macArtifacts.filter((filePath) => path.basename(filePath).includes(currentVersion));

const expectations =
  platform === "win32"
    ? [
        createExpectation(
          "bundle 目录存在",
          fs.existsSync(bundleRoot),
          fs.existsSync(bundleRoot) ? toRelative(bundleRoot) : "未找到 src-tauri/target/release/bundle",
        ),
        createExpectation(
          `检测到当前版本(${currentVersion}) Windows 安装包产物`,
          currentWindowsArtifacts.length > 0,
          currentWindowsArtifacts.length > 0
            ? currentWindowsArtifacts.map(toRelative).join("、")
            : windowsArtifacts.length > 0
              ? `已发现旧版本产物：${windowsArtifacts.map(toRelative).join("、")}`
              : "未找到 .msi / .exe，请先执行 npm run tauri:build",
        ),
      ]
    : platform === "darwin"
      ? [
          createExpectation(
            "bundle 目录存在",
            fs.existsSync(bundleRoot),
            fs.existsSync(bundleRoot) ? toRelative(bundleRoot) : "未找到 src-tauri/target/release/bundle",
          ),
        createExpectation(
          `检测到当前版本(${currentVersion}) macOS 安装包产物`,
          currentMacArtifacts.length > 0 || macArtifacts.some((filePath) => /(?:^|[\\/]).+\.app(?:[\\/]|$)/i.test(filePath)),
          currentMacArtifacts.length > 0
            ? currentMacArtifacts.map(toRelative).join("、")
            : macArtifacts.length > 0
              ? macArtifacts.map(toRelative).join("、")
              : "未找到 .app / .dmg，请先执行 npm run tauri:build",
          ),
        ]
      : [
          createExpectation(
            "bundle 目录存在",
            fs.existsSync(bundleRoot),
            fs.existsSync(bundleRoot) ? toRelative(bundleRoot) : "未找到 src-tauri/target/release/bundle",
          ),
        ];

console.log("CommandDeck 构建产物校验");
console.log("========================");

for (const expectation of expectations) {
  console.log(`${expectation.passed ? "✅" : "❌"} ${expectation.name}: ${expectation.detail}`);
}

console.log("");
console.log("发现的 bundle 文件");
console.log("------------------");
console.log(allBundleFiles.length > 0 ? allBundleFiles.map(toRelative).join("\n") : "当前尚未发现 bundle 产物。");

const failures = expectations.filter((item) => !item.passed);
if (failures.length > 0) {
  console.log("");
  console.error("构建产物校验未通过。");
  process.exit(1);
}

console.log("");
console.log("构建产物校验通过。");

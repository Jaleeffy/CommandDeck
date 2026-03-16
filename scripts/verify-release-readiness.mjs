import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

const requiredDocs = [
  "README.md",
  "docs/packaging-checklist.md",
  "docs/faq.md",
  "docs/known-limitations.md",
  "docs/release-notes-template.md",
  "docs/smoke-test-checklist.md",
  "docs/platform-validation-matrix.md",
  "docs/screenshot-shot-list.md",
];

const requiredIcons = [
  "src-tauri/icons/32x32.png",
  "src-tauri/icons/128x128.png",
  "src-tauri/icons/128x128@2x.png",
  "src-tauri/icons/icon.icns",
  "src-tauri/icons/icon.ico",
];

function readTextFile(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function exists(relativePath) {
  return fs.existsSync(path.join(root, relativePath));
}

function readJson(relativePath) {
  return JSON.parse(readTextFile(relativePath));
}

function readCargoPackageMeta() {
  const cargoToml = readTextFile("src-tauri/Cargo.toml");
  const packageName = cargoToml.match(/^name = "(.+)"$/m)?.[1] ?? "";
  const description = cargoToml.match(/^description = "(.+)"$/m)?.[1] ?? "";
  const libName = cargoToml.match(/^\[lib\][\s\S]*?^name = "(.+)"$/m)?.[1] ?? "";

  return {
    packageName,
    description,
    libName,
  };
}

function createCheck(name, passed, detail) {
  return { name, passed, detail };
}

const pkg = readJson("package.json");
const tauriConfig = readJson("src-tauri/tauri.conf.json");
const cargoMeta = readCargoPackageMeta();
const readme = readTextFile("README.md");

const checks = [
  createCheck(
    "版本单一来源同步",
    pkg.version === tauriConfig.version,
    `package.json=${pkg.version} / tauri.conf.json=${tauriConfig.version}`,
  ),
  createCheck(
    "产品名称一致",
    pkg.name === "commanddeck" && tauriConfig.productName === "CommandDeck" && cargoMeta.packageName === "commanddeck",
    `npm=${pkg.name} / tauri=${tauriConfig.productName} / cargo=${cargoMeta.packageName}`,
  ),
  createCheck(
    "应用标识符合约定",
    tauriConfig.identifier === "com.commanddeck.desktop" && !tauriConfig.identifier.endsWith(".app"),
    `identifier=${tauriConfig.identifier}`,
  ),
  createCheck(
    "窗口标题已设置",
    tauriConfig.app?.windows?.[0]?.title === "CommandDeck · AI CLI 版本管家",
    `title=${tauriConfig.app?.windows?.[0]?.title ?? "未配置"}`,
  ),
  createCheck(
    "Cargo 描述已品牌化",
    cargoMeta.description === "CommandDeck · AI CLI 版本管家" && cargoMeta.libName === "commanddeck_lib",
    `description=${cargoMeta.description} / lib=${cargoMeta.libName}`,
  ),
  createCheck(
    "图标资源完整",
    requiredIcons.every(exists),
    requiredIcons.filter((iconPath) => !exists(iconPath)).join("、") || "全部存在",
  ),
  createCheck(
    "发布文档完整",
    requiredDocs.every(exists),
    requiredDocs.filter((docPath) => !exists(docPath)).join("、") || "全部存在",
  ),
  createCheck(
    "README 已链接发布文档",
    ["docs/faq.md", "docs/known-limitations.md", "docs/release-notes-template.md"].every((item) =>
      readme.includes(item),
    ),
    "检查 README 中 FAQ / 已知限制 / 发布说明模板入口",
  ),
  createCheck(
    "构建脚本包含发布校验入口",
    typeof pkg.scripts["verify:release"] === "string" && typeof pkg.scripts["release:prep"] === "string",
    `verify:release=${pkg.scripts["verify:release"] ?? "未配置"} / release:prep=${pkg.scripts["release:prep"] ?? "未配置"}`,
  ),
];

console.log("CommandDeck 发布就绪校验");
console.log("========================");

for (const check of checks) {
  console.log(`${check.passed ? "✅" : "❌"} ${check.name}: ${check.detail}`);
}

console.log("");
console.log("人工确认项");
console.log("--------");
console.log("- Windows: 确认 where.exe link / npm run tauri:build / .msi/.exe 产物");
console.log("- macOS: 确认真机构建、签名、公证与 .app/.dmg 产物");
console.log("- 体验: 按 docs/smoke-test-checklist.md 完成冒烟验证");
console.log("- 素材: 按 docs/screenshot-shot-list.md 补齐应用截图");

const failures = checks.filter((check) => !check.passed);

if (failures.length > 0) {
  console.log("");
  console.error("发布就绪校验未通过。");
  process.exit(1);
}

console.log("");
console.log("配置与文档层面的发布就绪校验通过。");

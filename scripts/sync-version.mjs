import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const packagePath = path.join(root, "package.json");
const tauriConfigPath = path.join(root, "src-tauri", "tauri.conf.json");

const pkg = JSON.parse(fs.readFileSync(packagePath, "utf8"));
const tauriConfig = JSON.parse(fs.readFileSync(tauriConfigPath, "utf8"));

if (tauriConfig.version !== pkg.version) {
  tauriConfig.version = pkg.version;
  fs.writeFileSync(tauriConfigPath, JSON.stringify(tauriConfig, null, 2) + "\n", "utf8");
  console.log(`已同步 Tauri 版本号 -> ${pkg.version}`);
} else {
  console.log(`版本已同步，无需更新 -> ${pkg.version}`);
}

import fs from "node:fs";
import path from "node:path";

const projectRoot = process.cwd();
const packageJsonPath = path.join(projectRoot, "package.json");
const bundleRoot = path.join(projectRoot, "src-tauri", "target", "release", "bundle");

function ensureFileExists(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label}不存在: ${path.relative(projectRoot, filePath)}`);
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function resolveNotes(version) {
  const directNotes = process.env.UPDATER_NOTES?.trim();
  if (directNotes) {
    return directNotes;
  }

  const notesFile = process.env.UPDATER_NOTES_FILE?.trim();
  if (notesFile) {
    const resolvedNotesFile = path.isAbsolute(notesFile) ? notesFile : path.join(projectRoot, notesFile);
    ensureFileExists(resolvedNotesFile, "更新说明文件");
    return fs.readFileSync(resolvedNotesFile, "utf8").trim();
  }

  return `CommandDeck v${version} 发布。`;
}

function buildGithubAssetUrl(repository, tag, filename) {
  return `https://github.com/${repository}/releases/download/${tag}/${filename}`;
}

function main() {
  const packageJson = readJson(packageJsonPath);
  const version = packageJson.version;
  const repository = process.env.GITHUB_REPOSITORY?.trim() || "Jaleeffy/CommandDeck";
  const tag = process.env.GITHUB_RELEASE_TAG?.trim() || `v${version}`;
  const notes = resolveNotes(version);
  const pubDate = process.env.UPDATER_PUB_DATE?.trim() || new Date().toISOString();

  const nsisFilename = `CommandDeck_${version}_x64-setup.exe`;
  const nsisPath = path.join(bundleRoot, "nsis", nsisFilename);
  const nsisSignaturePath = `${nsisPath}.sig`;
  const outputPath = path.join(bundleRoot, "latest.json");

  ensureFileExists(nsisPath, "NSIS 安装包");
  ensureFileExists(nsisSignaturePath, "NSIS 签名文件");

  const signature = fs.readFileSync(nsisSignaturePath, "utf8").trim();
  const manifest = {
    version,
    notes,
    pub_date: pubDate,
    platforms: {
      "windows-x86_64": {
        signature,
        url: buildGithubAssetUrl(repository, tag, nsisFilename),
      },
    },
  };

  fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  console.log("Updater manifest 已生成:");
  console.log(`- ${path.relative(projectRoot, outputPath)}`);
  console.log(`- version: ${version}`);
  console.log(`- url: ${manifest.platforms["windows-x86_64"].url}`);
}

main();

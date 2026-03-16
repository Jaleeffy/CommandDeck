# CommandDeck · AI CLI 版本管家

CommandDeck 是一个基于 **Tauri 2 + Vite + TypeScript + Rust** 的桌面工具，用于统一管理常见 AI 编程 CLI 的：

- 本地版本检测
- npm 最新版本检测
- 安装 / 更新 / 卸载
- 批量安装与批量更新
- 发布前环境检查与诊断导出

目标平台：

- Windows
- macOS

---

## 本地开发

```bash
npm install
npm run doctor
npm run tauri:dev
```

> `package.json` 是版本单一来源，执行 `build / tauri:dev / tauri:build` 时会自动同步 `src-tauri/tauri.conf.json`。

---

## 构建前置依赖

### Windows

- Node.js / npm
- Rust / Cargo
- WebView2 Runtime
- Visual Studio 2022 Build Tools（或 Visual Studio 2022）
- 勾选 **使用 C++ 的桌面开发**

验证：

```powershell
where.exe link
npm run doctor
```

若已安装 Build Tools 但仍找不到 `link.exe`，请重开终端，或改用 **Developer PowerShell for VS 2022** / 先执行 `vcvars64.bat`。

### macOS

- Node.js / npm
- Rust / Cargo
- Xcode Command Line Tools
- 正式产物需在 macOS 本机完成构建、签名与公证

---

## 推荐发布命令顺序

```bash
npm run release:prep
npm run tauri:build
npm run updater:manifest
npm run verify:bundle
```

说明：

- `npm run release:prep`：前端构建 + 配置/文档层发布校验
- `npm run tauri:build`：正式桌面打包
- `npm run updater:manifest`：生成 GitHub Releases 使用的 `latest.json`
- `npm run verify:bundle`：构建后产物校验

---

## 应用内更新（Tauri Updater）

桌面版已接入 **GitHub Releases** 更新源，默认地址：

```text
https://github.com/Jaleeffy/CommandDeck/releases/latest/download/latest.json
```

本地打包前请准备以下本地私钥文件（已被 `.gitignore` 忽略，不会入库）：

- `.tauri/commanddeck.key`
- `.tauri/commanddeck.key.password`

GitHub Actions 发布时需要配置仓库 Secrets：

- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

仓库内已提供自动发布工作流：`.github/workflows/release.yml`

发布流程：

```bash
git tag v0.1.1
git push origin v0.1.1
```

工作流会自动：

- 构建 Windows 安装包
- 生成 `.sig` 签名
- 生成 `latest.json`
- 上传到对应 GitHub Release

---

## 文档导航

- 最终发布闸门：`docs/final-release-gate.md`
- 打包发布清单：`docs/packaging-checklist.md`
- 冒烟测试清单：`docs/smoke-test-checklist.md`
- 平台验证矩阵：`docs/platform-validation-matrix.md`
- FAQ：`docs/faq.md`
- 已知限制：`docs/known-limitations.md`
- 发布说明模板：`docs/release-notes-template.md`
- 截图清单：`docs/screenshot-shot-list.md`
- 仓库清理总结：`docs/repo-cleanup-summary.md`

---

## 项目结构

```text
src/                    前端界面与交互逻辑
src/assets/             品牌图标资源
src-tauri/              Tauri Rust 后端与打包配置
scripts/                环境检查、构建与发布辅助脚本
docs/                   发布文档与验收清单
```

---

## 已知限制

- Windows 打包仍依赖 Visual Studio 2022 Build Tools 与 `link.exe`
- macOS 正式分发需在 macOS 本机完成构建、签名与公证
- 某些 CLI 若更改版本输出格式，可能影响本地版本识别
- npm registry 波动会导致部分工具显示“状态未知”

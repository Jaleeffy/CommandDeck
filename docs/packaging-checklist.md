# CommandDeck 打包发布清单

> 产品名：**CommandDeck**  
> 产品定位：AI CLI 版本管家 / 跨平台桌面管理工具

## 通用发布前检查

- [ ] `npm install`
- [ ] `npm run doctor`
- [ ] `npm run build`
- [ ] 确认 `src-tauri/tauri.conf.json` 的版本号正确
- [ ] 确认图标与产品名称已更新为正式版
- [ ] 手工验证安装、更新、移除、自动检测、搜索、状态过滤
- [ ] 清理调试日志与无用资源

## Windows 打包清单

### 前置依赖

- [ ] 安装 Rust / Cargo
- [ ] 安装 WebView2 Runtime
- [ ] 安装 Visual Studio 2022 Build Tools / Visual Studio 2022
- [ ] 勾选“使用 C++ 的桌面开发”
- [ ] 执行 `where.exe link`，确认 `link.exe` 可用
- [ ] 若 `link.exe` 不可用，使用 Developer PowerShell for VS 2022 或先执行 `vcvars64.bat`

### 构建命令

```bash
npm run release:prep
npm run tauri:build
```

### 构建后检查

- [ ] 检查 `.msi` / `.exe` 产物是否生成
- [ ] 验证应用图标、窗口标题、版本号
- [ ] 验证首次启动是否正常
- [ ] 验证安装后 `npm` 相关动作是否可执行
- [ ] 如需外发，补充代码签名

## macOS 打包清单

### 前置依赖

- [ ] 在 macOS 机器上执行构建
- [ ] 安装 Rust / Cargo
- [ ] 安装 Xcode Command Line Tools
- [ ] 准备 Apple Developer 签名与公证信息（如需正式分发）

### 构建命令

```bash
npm run release:prep
npm run tauri:build
```

### 构建后检查

- [ ] 检查 `.app` / `.dmg` 产物是否生成
- [ ] 验证 Dock 图标、窗口标题、版本号
- [ ] 验证 Gatekeeper / 签名 / 公证策略
- [ ] 验证安装后 CLI 探测与 npm 操作权限

## 建议发布节奏

1. 先在 Windows 完成本地验证
2. 再在 macOS 真机构建与验证
3. 最后再做签名、公证、发布说明整理

## 配套文档

- FAQ：`docs/faq.md`
- 已知限制：`docs/known-limitations.md`
- 发布说明模板：`docs/release-notes-template.md`
- 冒烟测试清单：`docs/smoke-test-checklist.md`
- 平台验证矩阵：`docs/platform-validation-matrix.md`
- 截图清单：`docs/screenshot-shot-list.md`
- 最终发布闸门：`docs/final-release-gate.md`
- 仓库清理总结：`docs/repo-cleanup-summary.md`

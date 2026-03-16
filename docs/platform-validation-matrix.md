# CommandDeck 平台验证矩阵

| 项目 | Windows | macOS | 备注 |
|---|---|---|---|
| `npm run doctor` | 待验证 | 待验证 | Windows 需额外检查 `link.exe` |
| `npm run tauri:dev` | 待验证 | 待验证 | |
| `npm run tauri:build` | 阻塞中 | 待验证 | 当前 Windows 仍缺 MSVC linker |
| WebView / 系统依赖 | WebView2 | Xcode CLT | |
| 安装包产物 | `.msi` / `.exe` | `.app` / `.dmg` | |
| 图标 / 标题校验 | 待验证 | 待验证 | |
| 安装 / 更新 / 卸载 | 待验证 | 待验证 | |
| 诊断导出 | 待验证 | 待验证 | |

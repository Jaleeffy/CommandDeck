# CommandDeck 最终待办

> 当前目标：完成首版发布前最后收口  
> 当前状态：代码与文档已基本收口，剩余主要是 **环境、验收、产物确认**

---

## 阻塞项

### 1. Windows 打包环境
- [ ] 安装 Visual Studio 2022 Build Tools
- [ ] 勾选 **使用 C++ 的桌面开发**
- [ ] 确认 `where.exe link`
- [ ] 执行 `npm run doctor`

### 2. Windows 正式打包
- [ ] 执行 `npm run release:prep`
- [ ] 执行 `npm run tauri:build`
- [ ] 执行 `npm run verify:bundle`
- [ ] 确认生成 `.msi` / `.exe`

---

## 发布验收项

### 3. Windows 产物验收
- [ ] 安装包名称符合品牌命名
- [ ] 应用图标正确
- [ ] 窗口标题正确
- [ ] 版本号正确
- [ ] 首次启动正常
- [ ] 卸载流程正常

### 4. 核心功能手工回归
- [ ] 本地版本检测
- [ ] npm 最新版本检测
- [ ] 单个安装
- [ ] 单个更新
- [ ] 单个卸载
- [ ] 批量安装缺失工具
- [ ] 批量更新可升级工具
- [ ] 自动检测间隔设置
- [ ] 设置持久化恢复
- [ ] 日志筛选 / 清空
- [ ] 诊断报告导出 / 复制
- [ ] 原生打开目录 / 文档 / 官网

### 5. 素材与发布说明
- [ ] 准备应用截图
- [ ] 按 `docs/release-notes-template.md` 整理发布说明

---

## macOS 待办

- [ ] 明确首版是否同时做 macOS 正式分发
- [ ] 在 macOS 真机执行构建
- [ ] 验证 `.app` / `.dmg`
- [ ] 明确签名 / 公证是否进入本轮

---

## 后续迭代

- [ ] 评估是否接入 Tauri updater
- [ ] 明确更新源与版本策略
- [ ] 设计应用内更新提示流程
- [ ] 补核心逻辑单测
- [ ] 补关键流程集成测试

---

## 推荐执行顺序

1. `where.exe link`
2. `npm run doctor`
3. `npm run release:prep`
4. `npm run tauri:build`
5. `npm run verify:bundle`
6. 按 `docs/smoke-test-checklist.md` 完成冒烟测试
7. 整理截图与发布说明

---

## 参考文档

- `docs/final-release-gate.md`
- `docs/packaging-checklist.md`
- `docs/smoke-test-checklist.md`
- `docs/platform-validation-matrix.md`
- `docs/screenshot-shot-list.md`

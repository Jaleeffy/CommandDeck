# CommandDeck 最终发布闸门

> 用于首版发布前的最终收口，按顺序执行即可

## 一、环境闸门

### Windows

```powershell
where.exe link
npm run doctor
```

必须满足：

- `link.exe` 可找到
- doctor 全部通过

### macOS

- 在 macOS 真机执行构建
- 已安装 Xcode Command Line Tools
- 已确认签名 / 公证策略

## 二、构建闸门

```bash
npm run release:prep
npm run tauri:build
```

构建后再执行：

```bash
npm run verify:bundle
```

## 三、体验闸门

按以下文档逐项确认：

- `docs/smoke-test-checklist.md`
- `docs/platform-validation-matrix.md`
- `docs/known-limitations.md`

## 四、素材与文档闸门

确认以下文档与素材已齐：

- `docs/release-notes-template.md`
- `docs/faq.md`
- `docs/screenshot-shot-list.md`
- 发布截图文件本身

## 五、允许发布的判定条件

只有以下条件同时成立，才进入正式发布：

1. `npm run release:prep` 通过
2. `npm run tauri:build` 通过
3. `npm run verify:bundle` 通过
4. 冒烟测试清单通过
5. 关键截图已采集
6. 已知限制已确认可接受

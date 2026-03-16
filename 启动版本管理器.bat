@echo off
chcp 65001 >nul
title CommandDeck - Tauri 开发环境
echo ========================================
echo   CommandDeck
echo   AI CLI 版本管家
echo   Tauri 2 + Vite + Rust
echo   支持 Windows / macOS 打包
echo ========================================
echo.
cd /d "%~dp0"
if not exist "node_modules" (
    echo [1/2] 安装前端依赖...
    call npm install
    if errorlevel 1 goto :error
)
echo [2/2] 检查 Tauri 开发环境并启动...
call npm run tauri:dev
if errorlevel 1 goto :error
goto :eof

:error
echo.
echo [错误] 启动失败，请确认以下依赖已安装：
echo   - Node.js / npm
echo   - Rust 工具链
echo   - Tauri 官方前置依赖（Windows 需 WebView2 与 Visual Studio C++ Build Tools / link.exe）
echo   - 可先执行 npm run doctor 查看详细检测结果
echo.
pause

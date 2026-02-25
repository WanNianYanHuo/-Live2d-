@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 调试模式：主进程日志在下方，渲染进程请看弹出的开发者工具 Console
echo.
npm run debug

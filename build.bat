@echo off
chcp 65001 >nul
title 打包 长安桌宠 为 exe

:: 确保在脚本所在目录执行
cd /d %~dp0

echo ==============================
echo 当前目录: %cd%
echo ==============================

echo.
echo ==============================
echo 使用 npx 打包为 Windows exe
echo （已切换为国内镜像，加速依赖和 Electron 下载）
echo ==============================

echo.
echo 设置 npm 国内镜像: https://registry.npmmirror.com
cmd /c "npm config set registry https://registry.npmmirror.com"
echo npm 源设置命令已执行完毕。

echo.
echo 设置 Electron 国内二进制镜像: https://npmmirror.com/mirrors/electron/
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/

echo.
echo 开始打包（首次会自动下载安装 electron-packager 和 Electron，可能较慢）...
:: -y 自动同意安装，不再询问 Ok to proceed
echo 打包命令:
echo npx -y electron-packager . 长安桌宠 --platform=win32 --arch=x64 --out=dist --overwrite --icon=icon\favicon.ico --executable-name=长安桌宠
cmd /c "npx -y electron-packager . 长安桌宠 --platform=win32 --arch=x64 --out=dist --overwrite --icon=icon\favicon.ico --executable-name=长安桌宠"
echo 打包命令已执行完毕。

echo.
echo 如果上面有报错，请把整段输出复制给我。
echo.
echo 打包流程结束，请检查 dist 目录下是否生成“长安桌宠”的文件夹和 exe。
echo 按任意键退出本窗口...
pause
exit /b 0
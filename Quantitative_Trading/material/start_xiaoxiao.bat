@echo off
chcp 65001 >nul
echo [小小复盘] 正在拉取最新 A 股真实行情与龙虎榜数据...
node "%~dp0engine\update_data.mjs"
echo [小小复盘] 正在启动本地服务 http://127.0.0.1:8765 ...
start "" "http://127.0.0.1:8765"
node "%~dp0engine\serve.mjs"

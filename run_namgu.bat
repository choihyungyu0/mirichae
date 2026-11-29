@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 남구 건물 수집 시작 > namgu_fetch_log.txt
python collect\fetch_namgu_buildings.py >> namgu_fetch_log.txt 2>&1
echo 종료코드 %ERRORLEVEL% >> namgu_fetch_log.txt
echo 끝 >> namgu_fetch_log.txt

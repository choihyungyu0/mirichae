@echo off
chcp 65001 >nul
cd /d "%~dp0"
for /f "usebackq tokens=1,* delims==" %%a in (".env") do if "%%a"=="DATA_GO_KR_KEY" set DATA_GO_KR_KEY=%%b
set AREA_TAG=남구
echo 표제부 수집 시작 > namgu_register_log.txt
if "%DATA_GO_KR_KEY%"=="" (echo DATA_GO_KR_KEY 없음 >> namgu_register_log.txt) else (python collect\collect_register_area.py >> namgu_register_log.txt 2>&1)
echo 종료코드 %ERRORLEVEL% >> namgu_register_log.txt
echo 끝 >> namgu_register_log.txt

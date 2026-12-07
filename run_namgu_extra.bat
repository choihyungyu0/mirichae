@echo off
chcp 65001 >nul
cd /d "%~dp0"
for /f "usebackq tokens=1,* delims==" %%a in (".env") do if "%%a"=="DATA_GO_KR_KEY" set DATA_GO_KR_KEY=%%b
echo 추가 데이터 수집 시작 > namgu_extra_log.txt
python collect\collect_extra_namgu.py >> namgu_extra_log.txt 2>&1
echo 종료코드 %ERRORLEVEL% >> namgu_extra_log.txt
echo 끝 >> namgu_extra_log.txt

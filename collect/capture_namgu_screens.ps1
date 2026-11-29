# 빼곡 남구판 화면 캡처 → docs/screens/
# 미리 로컬 서버를 띄워 둔다:  python -m http.server 8767 --directory web
# 사용: powershell -File collect/capture_namgu_screens.ps1 [-Base http://localhost:8767/namgu/]
param([string]$Base = "http://localhost:8767/namgu/")

$chrome = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$root = Split-Path -Parent $PSScriptRoot
$out = Join-Path $root "docs\screens"
New-Item -ItemType Directory -Force $out | Out-Null
$profile = Join-Path $env:TEMP "namgu-capture-profile"

$shots = @(
  @("pc_01_weekly",      "?tab=weekly",                                              "1440,1100", 4000),
  @("pc_02_gosi_rep",    "?tab=gosi&gosi=624563",                                    "1440,1500", 4000),
  @("pc_03_bill",        "?tab=bill&bill=2206436",                                   "1440,1100", 4000),
  @("pc_04_map_rep",     "?tab=map&gosi=624563&engine=canvas",                                     "1440,900",  25000),
  @("pc_05_bld_card",    "?tab=map&gosi=624563&bld=2720010300111110000001863&engine=canvas",        "1440,900",  25000),
  @("pc_06_draft",       "?tab=draft&gosi=624563",                                   "1440,1700", 4000),
  @("pc_07_dong",        "?tab=dong",                                                "1440,1000", 4000),
  @("pc_08_std",         "?tab=std",                                                 "1440,2200", 4000),
  @("m375_01_weekly",    "?tab=weekly",                                              "375,1400",  4000),
  @("m375_02_gosi_rep",  "?tab=gosi&gosi=624563",                                    "375,1600",  4000),
  @("m375_03_map_card",  "?tab=map&gosi=624563&bld=2720010300111110000001863&engine=canvas",        "375,812",   25000),
  @("m375_04_draft",     "?tab=draft&gosi=624563",                                   "375,2000",  4000)
)
foreach ($s in $shots) {
  $file = Join-Path $out ($s[0] + ".png")
  $args = @("--headless=new", "--disable-gpu", "--hide-scrollbars", "--user-data-dir=$profile",
            "--window-size=$($s[2])", "--virtual-time-budget=$($s[3])", "--screenshot=$file", ($Base + $s[1]))
  if ($s[0].StartsWith("m375")) { $args = @("--user-agent=Mozilla/5.0 (Linux; Android 13) Mobile") + $args }
  & $chrome @args 2>$null | Out-Null
  if (Test-Path $file) { "{0}  {1:N0} KB" -f $s[0], ((Get-Item $file).Length / 1KB) } else { "{0}  실패" -f $s[0] }
}

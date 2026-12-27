# Gets new weather for the web page. Used by workflows/page.yml.
# The forecast that is on the page now is kept when a new one cannot be had, or when the app could not read it.
# What happened is written to app/data/log.txt, which is on the page too.
param([string]$Page)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Split-Path $PSScriptRoot -Parent
$data = Join-Path $root 'app/data'
$old = Join-Path ([IO.Path]::GetTempPath()) 'forecast-on-the-page'
$log = New-Object System.Collections.Generic.List[string]
function Note($text) { $line = "$text"; Write-Host $line; $log.Add($line) }

$clock = [Diagnostics.Stopwatch]::StartNew()
Note ('Checked ' + (Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm') + ' UTC')

# 1. what the page has now. Dated back a few hours, so that start.ps1 looks for something newer
New-Item -ItemType Directory -Force $old | Out-Null
foreach ($name in 'live.js', 'many.js') {
  Remove-Item (Join-Path $old $name) -ErrorAction SilentlyContinue
  if (-not $Page) { continue }
  try {
    $file = Join-Path $old $name
    Invoke-WebRequest "$($Page.TrimEnd('/'))/data/$name" -OutFile $file -UseBasicParsing -TimeoutSec 60
    Copy-Item $file (Join-Path $data $name) -Force
    (Get-Item (Join-Path $data $name)).LastWriteTime = (Get-Date).AddHours(-4)
  } catch { Note "  No earlier $name on the page" }
}

# 2. the same script as on a PC
try { & (Join-Path $root 'app/start.ps1') -NoWindow *>&1 | ForEach-Object { Note $_ } }
catch { Note "  The script stopped: $($_.Exception.Message)" }

# 3. can the app read it? 0: yes, 1: no, 2: all but the 30 versions
function Test-Forecast { $ErrorActionPreference = 'Continue'; & node (Join-Path $root 'tests/forecast.js') 2>&1 | ForEach-Object { Note $_ } }
function Restore($name, $variable, $why) {
  $file = Join-Path $old $name; $new = Join-Path $data $name
  if (Test-Path $file) { Copy-Item $file $new -Force; Note "  Back to the earlier $name" }
  elseif (-not ((Test-Path $new) -and (Get-Item $new).Length -lt 1000)) { [IO.File]::WriteAllText($new, "window.$variable = { error: ""$why"" };") }      # a short file already says what went wrong
}
Note ''
Test-Forecast
if ($LASTEXITCODE -eq 1) { Restore 'live.js' 'LIVE' 'The newest forecast could not be read.'; Test-Forecast }
if ($LASTEXITCODE -eq 2) { Restore 'many.js' 'MANY' 'The versions could not be read.' }
# after a change in the repository: does the simpler forecast tell the same weather? Not every three hours, it is one more download
if ($env:GITHUB_EVENT_NAME -and $env:GITHUB_EVENT_NAME -ne 'schedule') {
  try {
    $agent = "SailRoutePlanner/1.1 (https://github.com/$env:GITHUB_REPOSITORY)"
    $pair = foreach ($what in 'weather', 'current') {
      $file = Join-Path $old "$what.grb"; $file
      Invoke-WebRequest "https://api.met.no/weatherapi/gribfiles/1.1/?area=west_norway&content=$what" -OutFile $file -UserAgent $agent -UseBasicParsing -TimeoutSec 60
    }
    & { $ErrorActionPreference = 'Continue'; & node (Join-Path $root 'tests/compare.js') $pair[0] $pair[1] 2>&1 | ForEach-Object { Note $_ } }
  } catch { Note "  Not compared: $($_.Exception.Message)" }
}
$size = foreach ($name in 'live.js', 'many.js') { $file = Get-Item (Join-Path $data $name) -ErrorAction SilentlyContinue; if ($file) { '{0} {1:0.0} MB' -f $name, ($file.Length / 1MB) } }
Note ('  Size      ' + ($size -join ', '))
Note ('  Ready     ' + [math]::Round($clock.Elapsed.TotalSeconds) + ' seconds after the start')

[IO.File]::WriteAllLines((Join-Path $data 'log.txt'), $log)
# the same on the page of this run on GitHub, and as a note there that can be read without signing in
if ($env:GITHUB_STEP_SUMMARY) { [IO.File]::AppendAllText($env:GITHUB_STEP_SUMMARY, "``````text`n" + ($log -join "`n") + "`n```````n") }
if ($env:GITHUB_ACTIONS) { Write-Host ('::notice title=The weather for the page::' + (($log -join "`n") -replace '%', '%25' -replace "`n", '%0A')) }
exit 0

# After a change in the repository: the app as on a PC, in a new folder without any forecast.
# Does Start.bat get the weather and open the app, and what does the app say? Used by workflows/page.yml.
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch { }
$root = Split-Path $PSScriptRoot -Parent
$log = New-Object System.Collections.Generic.List[string]
function Note($text) { $line = "$text"; Write-Host $line; $log.Add($line) }

# a folder name that is as difficult as they come: spaces, brackets and a Norwegian letter
$folder = Join-Path $env:RUNNER_TEMP "Sail Route Planner [1] $([char]0xF8)"
& robocopy (Join-Path $root 'app') (Join-Path $folder 'app') /E /NFL /NDL /NJH /NJS /NP | Out-Null
[IO.File]::Copy((Join-Path $root 'Start.bat'), (Join-Path $folder 'Start.bat'))
foreach ($name in 'live.js', 'many.js') { [IO.File]::Delete((Join-Path $folder "app\data\$name")) }

Note "Windows PowerShell $($PSVersionTable.PSVersion), $([Environment]::OSVersion.VersionString)"
Note 'Start.bat says:'
$clock = [Diagnostics.Stopwatch]::StartNew()
Push-Location -LiteralPath $folder
& cmd.exe /c Start.bat 2>&1 | ForEach-Object { Note $_ }
Note "  finished with $LASTEXITCODE after $([math]::Round($clock.Elapsed.TotalSeconds)) seconds"
Pop-Location
Start-Sleep -Seconds 5
$seen = @(Get-Process msedge, chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle } | ForEach-Object { "$($_.ProcessName): $($_.MainWindowTitle)" })
$asked = @(Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'msedge|chrome' -and $_.CommandLine -match '--app=' } | Select-Object -First 1 | ForEach-Object { $_.CommandLine })
Note ('  window    ' + $(if ($seen) { $seen -join ', ' } else { 'none seen' }))
Note ('  opened as ' + $(if ($asked) { $asked[0] } else { 'nothing' }))
Get-Process msedge -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

Note 'The app says:'
& node (Join-Path $root 'tests/open.js') (New-Object System.Uri (Join-Path $folder 'app\index.html')).AbsoluteUri 2>&1 | ForEach-Object { Note $_ }

Note 'The simulator without graphics says:'
& node (Join-Path $root 'tests/sim3d.js') 2>&1 | Where-Object { "$_" -match 'BAD|arrive|plan|should be' } | ForEach-Object { Note $_ }

if ($env:GITHUB_ACTIONS) { Write-Host ('::notice title=The app on a Windows PC::' + (($log -join "`n") -replace '%', '%25' -replace "`n", '%0A')) }
exit 0

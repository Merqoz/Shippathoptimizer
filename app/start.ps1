# Gets the newest forecast, then opens the app in its own window. Started by Start.bat.
#   wind 1 km apart and current 800 m apart, every hour (fetch.cs), or a simpler forecast if that does not work
#   waves, and high and low water in Bergen
#   30 versions of the wind forecast, while the app is already open
# With -NoWindow it only gets the forecast. The web page on GitHub is made that way, see .github/workflows/page.yml.
param([switch]$NoWindow)

# MET Norway asks every app to say who is calling. Put your own e-mail address here if you like.
$contact = if ($env:GITHUB_REPOSITORY) { "https://github.com/$env:GITHUB_REPOSITORY" } else { 'personal use' }

$agent = "SailRoutePlanner/1.1 ($contact)"
$grib = 'https://api.met.no/weatherapi/gribfiles/1.1/?area=west_norway&content='
$tide = 'https://vannstand.kartverket.no/tideapi.php?lat=60.398046&lon=5.320487&datatype=tab&refcode=cd&place=&file=&lang=en&interval=60&dst=0&tzone=0&tide_request=locationdata'
$page = Join-Path $PSScriptRoot 'index.html'
$live = Join-Path $PSScriptRoot 'data\live.js'
$many = Join-Path $PSScriptRoot 'data\many.js'
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Say($text) { Write-Host "  $text" }

function Reason($problem) {
  $why = $problem.Exception
  while ($why.InnerException) { $why = $why.InnerException }
  ($why.Message -replace '["\\\r\n<>]', ' ').Trim()
}

function Get-Bytes($address) {
  $file = [IO.Path]::GetTempFileName()
  try {
    Invoke-WebRequest -Uri $address -UserAgent $agent -OutFile $file -UseBasicParsing -TimeoutSec 60
    # the comma keeps it one block of bytes
    return ,([IO.File]::ReadAllBytes($file))
  } finally { Remove-Item -LiteralPath $file -ErrorAction SilentlyContinue }
}

function Get-Grib($content) {
  $data = Get-Bytes ($grib + $content)
  # every GRIB file starts with these four letters
  if ($data.Length -lt 1000 -or [Text.Encoding]::ASCII.GetString($data, 0, 4) -ne 'GRIB') { throw 'The answer was not a forecast file.' }
  return ,$data
}

function Use-Reader {
  if (-not ('SailForecast' -as [type])) { Add-Type -IgnoreWarnings -TypeDefinition ([IO.File]::ReadAllText((Join-Path $PSScriptRoot 'fetch.cs'))) }
  [SailForecast]::Agent = $agent
}

# written beside the old file first, so that the app never sees half of it
function Save($path, $text) {
  [IO.File]::WriteAllText("$path.new", $text)
  for ($try = 1; ; $try++) {
    try { Move-Item -LiteralPath "$path.new" -Destination $path -Force; return }
    catch { if ($try -ge 6) { throw }; Start-Sleep -Seconds 1 }
  }
}

function Test-Fresh($path, $hours) {
  $file = Get-Item -LiteralPath $path -ErrorAction SilentlyContinue
  [bool]($file -and $file.Length -gt 100000 -and $file.LastWriteTime -gt (Get-Date).AddHours(-$hours))
}

try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }

if (Test-Fresh $live 2) {
  Say 'Using the forecast downloaded less than two hours ago.'
} else {
  try {
    $parts = @('fetched: "' + (Get-Date).ToUniversalTime().ToString('s') + 'Z"')
    try {
      Use-Reader
      # five minutes at most, then the simpler forecast
      [SailForecast]::Patience(300)
      Say 'Getting the wind from MET Norway, 1 km between the points...'
      $wind = [SailForecast]::Wind()
      Say 'Getting the current and tide, 800 m between the points...'
      $current = [SailForecast]::Current()
      $parts += 'detail: { ' + $wind + ', ' + $current + ' }'
    } catch {
      $why = Reason $_
      Say "That did not work: $why"
      Say 'Getting the simpler forecast instead...'
      $wind = [Convert]::ToBase64String((Get-Grib 'weather'))
      $current = [Convert]::ToBase64String((Get-Grib 'current'))
      $parts += ('wind: "' + $wind + '"'), ('current: "' + $current + '"'), ('plain: "' + $why + '"')
    }
    Say 'Getting the waves, and high and low water in Bergen...'
    try {
      $waves = Get-Grib 'waves'
      try { Use-Reader; $waves = [SailForecast]::Waves($waves) } catch { }                    # only what the app needs of it
      $parts += 'waves: "' + [Convert]::ToBase64String($waves) + '"'
    } catch { Say "No waves: $(Reason $_)" }
    try {
      $plain = [Globalization.CultureInfo]::InvariantCulture
      $from = (Get-Date).ToUniversalTime().AddHours(-12).ToString('yyyy-MM-ddTHH:mm', $plain)
      $to = (Get-Date).ToUniversalTime().AddHours(96).ToString('yyyy-MM-ddTHH:mm', $plain)
      $table = [Text.Encoding]::UTF8.GetString((Get-Bytes ($tide + '&fromtime=' + $from + '&totime=' + $to)))
      if ($table -notmatch 'waterlevel') { throw 'The answer was not a tide table.' }
      $parts += 'tide: ' + (ConvertTo-Json $table)
    } catch { Say "No tide table: $(Reason $_)" }
    Save $live ('window.LIVE = { ' + ($parts -join ', ') + ' };')
    Say 'Done.'
  } catch {
    $why = Reason $_
    Say "No new forecast: $why"
    # an earlier download may still cover the next days; the app checks that itself
    if (-not (Test-Fresh $live 72)) { try { Save $live ('window.LIVE = { error: "' + $why + '" };') } catch { } }
  }
}

$more = -not (Test-Fresh $many 3)
if (-not $NoWindow) {
  if ($more) { try { Save $many 'window.MANY = { wait: true };' } catch { } }
  Say 'Opening the app...'
  $address = (New-Object System.Uri $page).AbsoluteUri
  $places = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  $browser = $places | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
  if ($browser) { Start-Process $browser -ArgumentList "--app=$address", '--start-maximized', '--no-first-run' } else { Start-Process $page }
}

if ($more) {
  Say ''
  Say 'Getting 30 versions of the wind forecast, to show how sure the answer is.'
  if (-not $NoWindow) { Say 'You can use the app meanwhile. This window closes by itself.' }
  try {
    Use-Reader
    [SailForecast]::Patience(300)
    $text = [SailForecast]::Versions()
    Save $many ('window.MANY = ' + $text + ';')
  } catch {
    $why = Reason $_
    if ($NoWindow) { Say "No versions: $why" }
    if (-not ($NoWindow -and (Test-Fresh $many 24))) { try { Save $many ('window.MANY = { error: "' + $why + '" };') } catch { } }
  }
}
exit 0

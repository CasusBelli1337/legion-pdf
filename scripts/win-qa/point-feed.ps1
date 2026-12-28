# Points the INSTALLED Legion PDF on this Windows machine at a local test feed, or back at GitHub.
# QA only (docs/references/updates.md, "Proving an update on Windows").
#
# The installed app reads where to look for updates from resources\app-update.yml, which
# electron-builder writes at build time. This swaps in a generic feed (http://127.0.0.1:<port>/)
# and KEEPS publisherName, so the copy under test runs exactly the production code path: the
# same NsisUpdater, the same SHA-512 check, the same signature check, the same silent install.
# Nothing in the app changes and no switch is added to it: only someone who can already write
# to the install folder (and so could replace Legion PDF.exe itself) can do this.
#   point-feed.ps1 -Port 47123     point at the test feed (the original is kept as app-update.yml.release)
#   point-feed.ps1 -Restore        put the original back
param([int] $Port = 0, [switch] $Restore)
$ErrorActionPreference = 'Stop'
$resources = Join-Path $env:LOCALAPPDATA 'Programs\Legion PDF\resources'
$yml = Join-Path $resources 'app-update.yml'
$kept = Join-Path $resources 'app-update.yml.release'
if ($Restore) {
  if (Test-Path $kept) { Move-Item -Force $kept $yml }
  Get-Content $yml
  return
}
if ($Port -le 0) { throw 'give -Port or -Restore' }
if (-not (Test-Path $kept)) { Copy-Item $yml $kept }
$original = Get-Content $kept
$at = [array]::IndexOf($original, ($original | Where-Object { $_ -like 'publisherName:*' } | Select-Object -First 1))
$publisher = if ($at -ge 0) { $original[$at..($original.Count - 1)] -join "`n" } else { '' }
$cache = ($original | Where-Object { $_ -like 'updaterCacheDirName:*' }) -join ''
# useMultipleRangeRequest: false asks for one range at a time, as the GitHub provider does.
$text = "provider: generic`nurl: http://127.0.0.1:$Port/`nuseMultipleRangeRequest: false`n$cache`n$publisher`n"
[IO.File]::WriteAllText($yml, $text)
Get-Content $yml

# Keeps, and later puts back, the Legion PDF a laptop already had, so a test build can be
# installed over it and taken off again (a real person's laptop, not the VM). Everything stays on
# that laptop: the settings folder can hold signatures and an encrypted key.
#   keep-install.ps1 -Mode backup  -Folder <new folder>    copy the program, settings, update cache,
#                                                          shortcuts and registry keys; prove the copy
#   keep-install.ps1 -Mode restore -Folder <that folder>   after uninstalling the test build
#   keep-install.ps1 -Mode compare -Folder <that folder>   say what differs from the backup now
param(
  [Parameter(Mandatory = $true)] [ValidateSet('backup', 'restore', 'compare')] [string] $Mode,
  [Parameter(Mandatory = $true)] [string] $Folder
)
$ErrorActionPreference = 'Stop'
$places = [ordered]@{
  program  = "$env:LOCALAPPDATA\Programs\Legion PDF"
  settings = "$env:APPDATA\Legion PDF"
  cache    = "$env:LOCALAPPDATA\legion-librarius-updater"
}
$links = [ordered]@{
  start   = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Legion PDF.lnk"
  desktop = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Legion PDF.lnk'
}
# electron-builder names both keys after the appId, so they are the same for every version.
$guid = '4257cf1d-78b2-5ae5-b682-c4043fd0f1bf'
$classes = 'HKCU\Software\Classes'
$keys = [ordered]@{
  app       = "HKCU\Software\$guid"
  uninstall = "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\$guid"
  pdfclass  = "$classes\PDF Document"
  openwith  = "$classes\.pdf"
  verbs     = "$classes\SystemFileAssociations"
}
function Listing([string] $root) {
  if (-not (Test-Path -LiteralPath $root)) { return @() }
  @(Get-ChildItem -LiteralPath $root -Recurse -File -Force | ForEach-Object {
      "$($_.FullName.Substring($root.Length))`t$((Get-FileHash -LiteralPath $_.FullName).Hash)" } | Sort-Object)
}
function Compare-Kept {
  $bad = 0
  foreach ($name in $places.Keys) {
    $kept = Listing (Join-Path $Folder $name); $now = Listing $places[$name]
    $diff = @(if ($kept.Count -or $now.Count) { Compare-Object @($kept + '') @($now + '') })
    "$name`: kept $($kept.Count) files, now $($now.Count), different $($diff.Count)"
    $diff | Select-Object -First 10 | ForEach-Object { "   $($_.SideIndicator) $($_.InputObject)" }
    $bad += $diff.Count
  }
  foreach ($name in $keys.Keys) {
    $was = Join-Path $Folder "$name.reg"; $tmp = Join-Path $Folder "$name.now.reg"
    Remove-Item $tmp -ErrorAction SilentlyContinue
    cmd /c "reg export `"$($keys[$name])`" `"$tmp`" /y >nul 2>nul"
    $a = if (Test-Path $was) { (Get-FileHash $was).Hash } else { 'none' }
    $b = if (Test-Path $tmp) { (Get-FileHash $tmp).Hash } else { 'none' }
    "registry $name`: $(if ($a -eq $b) { 'same' } else { $bad++; 'DIFFERENT' })"
  }
  foreach ($name in $links.Keys) {
    $same = (Test-Path (Join-Path $Folder "$name.lnk")) -eq (Test-Path $links[$name])
    "shortcut $name`: $(if ($same) { 'same' } else { $bad++; 'DIFFERENT' })"
  }
  "differences: $bad"
}
if (Get-Process -Name 'Legion PDF' -ErrorAction SilentlyContinue) { throw 'Legion PDF is running: close it first' }
if ($Mode -eq 'backup') {
  if (Test-Path $Folder) { throw "$Folder exists already: a backup is never written over" }
  New-Item -ItemType Directory $Folder | Out-Null
  foreach ($name in $places.Keys) { if (Test-Path $places[$name]) { Copy-Item -LiteralPath $places[$name] -Destination (Join-Path $Folder $name) -Recurse -Force } }
  foreach ($name in $links.Keys) { if (Test-Path $links[$name]) { Copy-Item -LiteralPath $links[$name] -Destination (Join-Path $Folder "$name.lnk") } }
  foreach ($name in $keys.Keys) { cmd /c "reg export `"$($keys[$name])`" `"$(Join-Path $Folder "$name.reg")`" /y >nul 2>nul" }
}
if ($Mode -eq 'restore') {
  foreach ($name in $places.Keys) {
    $kept = Join-Path $Folder $name
    if (-not (Test-Path $kept)) { continue }
    if (Test-Path $places[$name]) { Remove-Item -LiteralPath $places[$name] -Recurse -Force }
    Copy-Item -LiteralPath $kept -Destination $places[$name] -Recurse -Force
  }
  foreach ($name in $links.Keys) { $kept = Join-Path $Folder "$name.lnk"; if (Test-Path $kept) { Copy-Item -LiteralPath $kept -Destination $links[$name] -Force } }
  foreach ($name in $keys.Keys) { $kept = Join-Path $Folder "$name.reg"; if (Test-Path $kept) { cmd /c "reg import `"$kept`" >nul 2>nul" } }
}
Compare-Kept

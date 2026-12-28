# Puts an installer in Downloads the way a browser leaves a download: with the Mark of the Web
# (Zone.Identifier, zone 3 = Internet), which is what makes SmartScreen judge it when it is
# opened. Then open it from the desktop session like a double-click:
#   desk.ps1 -Exe explorer.exe -Arguments <the path this prints>
#   download-copy.ps1 -Installer <path> [-Remove]
param([Parameter(Mandatory = $true)] [string] $Installer, [switch] $Remove)
$ErrorActionPreference = 'Stop'
$copy = Join-Path "$env:USERPROFILE\Downloads" (Split-Path $Installer -Leaf)
if ($Remove) {
  Remove-Item -LiteralPath $copy -Force -ErrorAction SilentlyContinue
  "removed: $copy"
  return
}
Copy-Item -LiteralPath $Installer -Destination $copy -Force
$name = Split-Path $Installer -Leaf
Set-Content -LiteralPath $copy -Stream Zone.Identifier -Value @(
  '[ZoneTransfer]', 'ZoneId=3',
  'ReferrerUrl=https://github.com/CasusBelli1337/legion-pdf/releases',
  "HostUrl=https://github.com/CasusBelli1337/legion-pdf/releases/download/test/$name"
)
"downloaded copy: $copy"
'mark of the web: ' + ((Get-Content -LiteralPath $copy -Stream Zone.Identifier) -join ' | ')

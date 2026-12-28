# Everything Legion PDF leaves on this Windows user account, as one readable list: what an
# install writes, what an uninstall must take away, and whether .pdf files still open in the
# user's own choice of app. Read-only.
#   state.ps1
$ErrorActionPreference = 'SilentlyContinue'
function Line([string] $what, $value) { '{0,-34} {1}' -f $what, $value }

$install = Join-Path $env:LOCALAPPDATA 'Programs\Legion PDF'
$uninstall = Get-ChildItem HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall |
  Where-Object { (Get-ItemProperty $_.PSPath).DisplayName -like 'Legion PDF*' }
Line 'install folder' $(if (Test-Path $install) { "$install ($((Get-ChildItem $install -Recurse -File).Count) files)" } else { 'none' })
Line 'Add/Remove Programs entry' $(if ($uninstall) { (Get-ItemProperty $uninstall.PSPath | ForEach-Object { "$($_.DisplayName) $($_.DisplayVersion), publisher '$($_.Publisher)'" }) } else { 'none' })
Line 'Start menu shortcut' (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Legion PDF.lnk")
Line 'desktop shortcut' (Test-Path (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Legion PDF.lnk')) # OneDrive often moves the Desktop folder
Line '.pdf open-with list (HKCU)' ((Get-Item 'HKCU:\Software\Classes\.pdf\OpenWithProgids').Property -join ', ')
Line '"PDF Document" open command' ((Get-ItemProperty 'HKCU:\Software\Classes\PDF Document\shell\open\command').'(default)')
Line '.pdf default (UserChoice)' ((Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\.pdf\UserChoice').ProgId)
$verbs = @(Get-ChildItem 'HKCU:\Software\Classes\SystemFileAssociations' -Recurse | Where-Object { $_.PSChildName -like 'LegionPDF.*' })
Line 'Explorer verbs (LegionPDF.*)' $verbs.Count
Line 'user settings (%APPDATA%)' $(if (Test-Path "$env:APPDATA\Legion PDF") { "$env:APPDATA\Legion PDF ($((Get-ChildItem "$env:APPDATA\Legion PDF" -Recurse -File).Count) files)" } else { 'none' })
Get-ChildItem $env:LOCALAPPDATA -Directory | Where-Object { $_.Name -match '^(legion|Legion)' } |
  ForEach-Object { Line 'updater cache (%LOCALAPPDATA%)' "$($_.FullName) ($((Get-ChildItem $_.FullName -Recurse -File).Count) files)" }
Get-Process -Name 'Legion PDF' | ForEach-Object { Line 'running' "pid $($_.Id), $($_.Path)" }

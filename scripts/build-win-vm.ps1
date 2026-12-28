# The Windows half of scripts/build-win-vm.sh: builds the NSIS installer in its own folder on the
# build VM with the portable Node in %LOCALAPPDATA%\librarius-build\node.
# Three lines arrive on stdin, never on a command line: the signing service's one-time token, its
# address (http://127.0.0.1:<port>, the SSH tunnel back to the machine holding the signing
# identity) and the publisher name the updater must demand. All three are empty for an unsigned build.
# Run again in the same folder (a resumed build), it skips `npm ci` when the lock file is unchanged
# and rebuilds everything after it from scratch.
param(
  [Parameter(Mandatory = $true)] [string] $Folder,
  # Test builds only (build-win-vm.sh --test-version): the version the app and installer carry.
  [string] $Version = ''
)
$ErrorActionPreference = 'Stop'
$token = [Console]::In.ReadLine()
$signUrl = [Console]::In.ReadLine()
$publisher = [Console]::In.ReadLine()
$signed = [bool]($token -and $signUrl)

$env:Path = (Join-Path $env:LOCALAPPDATA 'librarius-build\node') + ';' + $env:Path
Set-Location (Join-Path $env:LOCALAPPDATA "librarius-build\$Folder")

function Step([string] $what, [scriptblock] $run) {
  Write-Output "== $what ($(Get-Date -Format HH:mm:ss))"
  $global:LASTEXITCODE = 0
  & $run
  if ($LASTEXITCODE -ne 0) { throw "$what failed (exit $LASTEXITCODE)" }
}

$lockHash = (Get-FileHash -LiteralPath package-lock.json -Algorithm SHA256).Hash
$ciMarker = 'node_modules\.legion-ci-lock'
if ((Test-Path $ciMarker) -and ((Get-Content $ciMarker) -eq $lockHash)) {
  Write-Output '== npm ci: already done here for this lock file (resumed build)'
} else {
  Step 'npm ci' { npm.cmd ci --include=dev --no-audit --no-fund }
  Step 'electron binary' { node node_modules\electron\install.js }
  Set-Content -LiteralPath $ciMarker -Value $lockHash
}
Step 'pdf.js assets' { npm.cmd run sync:pdfjs }
Step 'electron-vite build' { node node_modules\electron-vite\bin\electron-vite.js build }
if (Test-Path release) { Remove-Item -Recurse -Force release }

$builderArgs = @('node_modules\electron-builder\cli.js', '--win', 'nsis')
# A test build is marked inside the app too (#seam:test-build-mark): only it honours the debugging
# switches Windows QA drives it with (electron/services/launch-hardening.ts).
if ($Version) { $builderArgs += "--config.extraMetadata.version=$Version", '--config.extraMetadata.legionPdfBuild=test' }
if ($signed) {
  $env:LEGION_SIGN_TOKEN = $token
  $env:LEGION_SIGN_URL = $signUrl
  $toolset = Join-Path (Get-Location) 'toolset'
  if (Test-Path $toolset) { Remove-Item -Recurse -Force $toolset }
  Step 'signed NSIS plugins and elevate.exe' {
    $said = node scripts\signing\prepare-nsis.mjs $toolset
    $said | Write-Output
    foreach ($line in $said) {
      if ($line -like "NSIS_DIR`t*") { $env:ELECTRON_BUILDER_NSIS_DIR = $line.Split("`t")[1] }
      if ($line -like "NSIS_RESOURCES_DIR`t*") { $env:ELECTRON_BUILDER_NSIS_RESOURCES_DIR = $line.Split("`t")[1] }
    }
  }
  if (-not $env:ELECTRON_BUILDER_NSIS_DIR -or -not $env:ELECTRON_BUILDER_NSIS_RESOURCES_DIR) {
    throw 'the signed NSIS folders were not reported'
  }
  # Written into the installed app's app-update.yml: an update not signed by this publisher is refused.
  $builderArgs += "--config.win.signtoolOptions.publisherName=$publisher"
}
Step 'electron-builder' { node @builderArgs }

# What Windows itself says about every program and library built, for build-win-vm.sh's gate
# (scripts/signing/check-shipped.mjs matches these to the installer's contents by SHA-256).
Step 'what Windows says about each signature' {
  $roots = @('release') + @(if ($signed) { 'toolset' })
  $files = Get-ChildItem -LiteralPath $roots -Recurse -File | Where-Object { $_.Extension -in '.exe', '.dll', '.node' }
  $lines = @(foreach ($file in $files) {
    $s = Get-AuthenticodeSignature -LiteralPath $file.FullName
    $who = if ($s.SignerCertificate) { $s.SignerCertificate.GetNameInfo(0, $false) } else { '' }
    $sha = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLower()
    "$sha`t$($s.Status)`t$who`t$($file.FullName)"
  })
  [IO.File]::WriteAllLines((Join-Path (Get-Location) 'release\signatures-vm.tsv'), [string[]]$lines)
  $counts = $lines | ForEach-Object { $_.Split("`t")[1] } | Group-Object | ForEach-Object { "$($_.Name) $($_.Count)" }
  Write-Output "$($lines.Count) programs and libraries: $($counts -join ', ')"
}

# Size and SHA-256 of what comes back, and how many files the app folder holds, so the rig can
# prove the copy it fetched and the app it unpacks from the installer.
Step 'deliverables' {
  $out = @(foreach ($file in Get-ChildItem -LiteralPath release -File | Where-Object { $_.Name -match '\.(exe|blockmap|yml|tsv)$' }) {
    "$((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLower())`t$($file.Length)`t$($file.Name)"
  })
  $out += "files`t$((Get-ChildItem -LiteralPath release\win-unpacked -Recurse -File).Count)`twin-unpacked"
  [IO.File]::WriteAllLines((Join-Path (Get-Location) 'release\deliverables.tsv'), [string[]]$out)
  $out | Write-Output
}
Write-Output '== build finished'

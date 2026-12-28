# Lists every network connection Legion PDF opens while it runs: polls Windows' own TCP and UDP
# tables for the app's processes four times a second, for -Seconds, and writes each remote address
# the first time it is seen, with the time since the watch began, the port and the process kind;
# at the end, the reverse-DNS name of each address. (Chromium resolves names itself, so Windows'
# DNS cache does not show them.) A connection that opens and closes inside 250 ms can slip
# between two looks: pair this with a net log from a test build for the addresses asked for.
# Start it (SSH session, in the background), then start the app. QA for the privacy page's "two
# happen on their own" (docs/references/updates.md, "Network").
#   net-watch.ps1 -Out C:\...\net.txt [-Seconds 240] [-Name 'Legion PDF']
param([Parameter(Mandatory = $true)] [string] $Out, [int] $Seconds = 240, [string] $Name = 'Legion PDF')
$ErrorActionPreference = 'SilentlyContinue'
$seen = @{}
$kinds = @{}
$lines = New-Object System.Collections.Generic.List[string]
$started = Get-Date
$lines.Add("watch started $($started.ToString('HH:mm:ss')), $Seconds s")
while (((Get-Date) - $started).TotalSeconds -lt $Seconds) {
  $ids = @(Get-Process -Name $Name).Id
  foreach ($id in $ids) {
    if (-not $kinds.ContainsKey($id)) {
      $line = (Get-CimInstance Win32_Process -Filter "ProcessId=$id").CommandLine
      $kinds[$id] = if ($line -match '--type=([a-z-]+)') { $Matches[1] } elseif ($line -match '--utility-sub-type=([a-zA-Z.]+)') { $Matches[1] } else { 'main' }
    }
  }
  $tcp = @(Get-NetTCPConnection | Where-Object { $_.OwningProcess -in $ids -and $_.RemoteAddress -notin '0.0.0.0', '::', '127.0.0.1', '::1' })
  foreach ($c in $tcp) {
    $key = "tcp $($c.RemoteAddress):$($c.RemotePort)"
    if (-not $seen.ContainsKey($key)) {
      $seen[$key] = $true
      $at = [int]((Get-Date) - $started).TotalSeconds
      $lines.Add(('{0,4}s  {1,-45} {2,-12} {3}' -f $at, $key, $c.State, $kinds[[int]$c.OwningProcess]))
    }
  }
  foreach ($u in @(Get-NetUDPEndpoint | Where-Object { $_.OwningProcess -in $ids })) {
    $key = "udp local $($u.LocalAddress):$($u.LocalPort)"
    if (-not $seen.ContainsKey($key)) {
      $seen[$key] = $true
      $lines.Add(('{0,4}s  {1,-45} {2,-12} {3}' -f [int]((Get-Date) - $started).TotalSeconds, $key, 'bound', $kinds[[int]$u.OwningProcess]))
    }
  }
  Start-Sleep -Milliseconds 250
}
$lines.Add('reverse DNS of each remote address:')
foreach ($key in @($seen.Keys | Where-Object { $_ -like 'tcp *' })) {
  $ip = ($key -replace '^tcp ', '') -replace ':\d+$', ''
  $name = (Resolve-DnsName -Type PTR $ip -QuickTimeout | Select-Object -First 1).NameHost
  $lines.Add("  $ip -> $(if ($name) { $name } else { '(no name)' })")
}
[IO.File]::WriteAllLines($Out, [string[]]$lines)

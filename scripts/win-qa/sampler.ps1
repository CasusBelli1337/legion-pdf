# Once a second, until the app copy named by -MainPid is gone (an SSH client that goes away does
# not end it, and forgotten samplers eat the memory being measured): what Legion PDF and its Tesseract processes use, and
# what the machine has left. One CSV line each, written straight out so the caller can act on it.
#   sampler.ps1 [-FloorMB 300]
# Below the floor for three looks in a row it stops the app copy named by -MainPid (and the
# Tesseract processes that copy started): a person's laptop is never driven into swap death.
param([int] $FloorMB = 300, [Parameter(Mandatory = $true)] [int] $MainPid)
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace LegionQa -Name Mem -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct M { public uint len, load; public ulong tp, ap, tpf, apf, tv, av, ex; }
[DllImport("kernel32.dll")] public static extern bool GlobalMemoryStatusEx(ref M m);
[DllImport("kernel32.dll")] public static extern bool GetSystemTimes(out long i, out long k, out long u);
'@
[Console]::Out.WriteLine('time,app_procs,app_private_mb,app_ws_mb,tess_procs,tess_private_mb,tess_ws_mb,free_mb,commit_free_mb,cpu_pct')
$i0 = 0L; $k0 = 0L; $u0 = 0L; [void][LegionQa.Mem]::GetSystemTimes([ref]$i0, [ref]$k0, [ref]$u0)
$low = 0
$clock = [Diagnostics.Stopwatch]::StartNew(); $n = 0
while ((Get-Process -Id $MainPid).Name -eq 'Legion PDF') {
  $n++; $wait = $n * 1000 - $clock.ElapsedMilliseconds; if ($wait -gt 0) { Start-Sleep -Milliseconds $wait } else { $n = [int]($clock.ElapsedMilliseconds / 1000) }
  $app = @(Get-Process -Name 'Legion PDF'); $tess = @(Get-Process -Name 'tesseract')
  $m = New-Object LegionQa.Mem+M; $m.len = 64; [void][LegionQa.Mem]::GlobalMemoryStatusEx([ref]$m)
  $i1 = 0L; $k1 = 0L; $u1 = 0L; [void][LegionQa.Mem]::GetSystemTimes([ref]$i1, [ref]$k1, [ref]$u1)
  $all = ($k1 - $k0) + ($u1 - $u0); $cpu = if ($all -gt 0) { 100 * (1 - ($i1 - $i0) / $all) } else { 0 }
  $i0 = $i1; $k0 = $k1; $u0 = $u1
  $sum = { param($set, $what) [int](($set | Measure-Object $what -Sum).Sum / 1MB) }
  $free = [int]($m.ap / 1MB)
  [Console]::Out.WriteLine(('{0:HH:mm:ss},{1},{2},{3},{4},{5},{6},{7},{8},{9:N0}' -f (Get-Date), $app.Count, (& $sum $app 'PrivateMemorySize64'), (& $sum $app 'WorkingSet64'), $tess.Count, (& $sum $tess 'PrivateMemorySize64'), (& $sum $tess 'WorkingSet64'), $free, [int]($m.apf / 1MB), $cpu))
  $low = if ($free -lt $FloorMB) { $low + 1 } else { 0 }
  if ($low -ge 3) {
    $kids = @(Get-CimInstance Win32_Process -Filter "Name='tesseract.exe' AND ParentProcessId=$MainPid" | ForEach-Object ProcessId)
    $main = Get-Process -Id $MainPid
    if ($main.Name -eq 'Legion PDF') { Stop-Process -Id (@($MainPid) + $kids) -Force; [Console]::Out.WriteLine("STOPPED,free memory was under $FloorMB MB for 3 s") }
    break
  }
}

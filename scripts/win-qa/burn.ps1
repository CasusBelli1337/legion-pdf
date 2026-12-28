# Another heavy program, for the length of one test: keeps -Threads cores busy for -Seconds, then
# ends by itself. Runs in the SSH session, normal priority, like any other program would.
param([int] $Threads = 4, [int] $Seconds = 60)
$end = (Get-Date).AddSeconds($Seconds)
$jobs = 1..$Threads | ForEach-Object {
  $p = [PowerShell]::Create().AddScript({ param($end) $x = 1.0; while ([DateTime]::Now -lt $end) { for ($i = 0; $i -lt 200000; $i++) { $x = [Math]::Sqrt($x + $i) } } }).AddArgument($end)
  @{ shell = $p; wait = $p.BeginInvoke() }
}
"burning $Threads threads for $Seconds s, pid $PID"
$jobs | ForEach-Object { [void]$_.shell.EndInvoke($_.wait); $_.shell.Dispose() }
'burner done'

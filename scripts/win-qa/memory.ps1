# How much memory a running program uses, all its processes together (Electron runs a main
# process, a window process, a GPU process and helpers): private bytes, which is what Task
# Manager's "Memory" column shows, and the working set. Read-only; runs in the SSH session.
#   memory.ps1 [-Name 'Legion PDF']
param([string] $Name = 'Legion PDF')
$all = @(Get-Process -Name $Name -ErrorAction SilentlyContinue)
if ($all.Count -eq 0) { "no '$Name' running"; return }
$private = ($all | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB
$working = ($all | Measure-Object WorkingSet64 -Sum).Sum / 1MB
'{0} processes: private {1:N0} MB, working set {2:N0} MB' -f $all.Count, $private, $working
$all | Sort-Object PrivateMemorySize64 -Descending | ForEach-Object {
  '  pid {0,-6} private {1,6:N0} MB  {2}' -f $_.Id, ($_.PrivateMemorySize64 / 1MB), ((Get-CimInstance Win32_Process -Filter "ProcessId=$($_.Id)").CommandLine -replace '^.*?--type=([a-z-]+).*$', '$1' -replace '^".*?"\s*', 'main ')
}

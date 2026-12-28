# The names a program asked Windows to look up, from Windows' own DNS client log (event 3006,
# which carries the asking process). The log is off by default: -Start switches it on and says
# whether it was on; -Read lists the lookups by the named program since -Since; -Stop puts the
# log back the way -Start found it (-WasOn). Pair with net-watch.ps1 (connections) for the
# network proof in docs/references/updates.md. A lookup that Chromium makes with its own resolver
# instead of Windows' would not show here; the net log of a test build says which resolver ran.
#   dns-log.ps1 -Start | -Read -Since '2026-12-15T03:40:00' [-Name 'Legion PDF'] | -Stop [-WasOn]
param([switch] $Start, [switch] $Read, [switch] $Stop, [switch] $WasOn, [string] $Since = '', [string] $Name = 'Legion PDF')
$log = 'Microsoft-Windows-DNS-Client/Operational'
if ($Start) {
  $on = (Get-WinEvent -ListLog $log).IsEnabled
  wevtutil sl $log /e:true
  "was on: $on"
}
if ($Read) {
  $ids = @(Get-Process -Name $Name -ErrorAction SilentlyContinue).Id
  $from = [datetime]::Parse($Since)
  $events = @(Get-WinEvent -LogName $log -ErrorAction SilentlyContinue | Where-Object { $_.Id -eq 3006 -and $_.TimeCreated -ge $from })
  $mine = @($events | Where-Object { $_.ProcessId -in $ids })
  "lookups since $($from.ToString('HH:mm:ss')): $($events.Count) by any program, $($mine.Count) by $Name"
  $mine | Sort-Object TimeCreated | ForEach-Object {
    '  {0}  +{1,5:N1}s  {2}  pid {3}' -f $_.TimeCreated.ToString('HH:mm:ss'), ($_.TimeCreated - $from).TotalSeconds, $_.Properties[0].Value, $_.ProcessId
  }
}
if ($Stop) {
  wevtutil sl $log /e:$(if ($WasOn) { 'true' } else { 'false' })
  "log on: $((Get-WinEvent -ListLog $log).IsEnabled)"
}

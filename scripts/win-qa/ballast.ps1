# Another program holding memory, for the length of one test: takes memory (and writes to it, so it
# is really used) until only -LeaveMB is free, holds it for -Seconds, then ends and gives it back.
param([Parameter(Mandatory = $true)] [int] $LeaveMB, [int] $Seconds = 120)
$held = New-Object System.Collections.Generic.List[byte[]]
$free = { [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1024) }
while ((& $free) -gt $LeaveMB + 50 -and $held.Count -lt 400) {
  $block = New-Object byte[] (50MB)
  for ($i = 0; $i -lt $block.Length; $i += 4096) { $block[$i] = [byte]($i % 251 + 1) }
  $held.Add($block)
}
"holding $($held.Count * 50) MB, $(& $free) MB free"
Start-Sleep $Seconds

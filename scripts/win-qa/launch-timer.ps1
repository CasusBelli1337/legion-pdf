# Measures how long a program takes to open: from the moment Windows started its process to the
# moment its first titled window is on screen (what an attorney sees). Runs in the desktop session
# (desk.ps1 -Wait) WHILE the program is started separately (desk.ps1 without -Wait): a program
# started from inside this task would live in its job and keep the task from ending.
#   launch-timer.ps1 -Name 'Legion PDF' -Out <file.txt> [-TimeoutSec 60]
param(
  [Parameter(Mandatory = $true)] [string] $Name,
  [Parameter(Mandatory = $true)] [string] $Out,
  [int] $TimeoutSec = 60
)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [Windows.Automation.AutomationElement]
$deadline = (Get-Date).AddSeconds($TimeoutSec)
$result = "no '$Name' window within $TimeoutSec s"
while ((Get-Date) -lt $deadline) {
  $first = Get-Process -Name $Name -ErrorAction SilentlyContinue | Sort-Object StartTime | Select-Object -First 1
  foreach ($p in Get-Process -Name $Name -ErrorAction SilentlyContinue) {
    $cond = New-Object Windows.Automation.PropertyCondition($A::ProcessIdProperty, $p.Id)
    $window = $A::RootElement.FindFirst([Windows.Automation.TreeScope]::Children, $cond)
    if ($window -and $window.Current.Name) {
      $ms = [int]((Get-Date) - $first.StartTime).TotalMilliseconds
      $result = "window '$($window.Current.Name)' $ms ms after the process started ($($first.StartTime.ToString('HH:mm:ss.fff')))"
      $deadline = Get-Date
      break
    }
  }
  Start-Sleep -Milliseconds 50
}
[IO.File]::WriteAllLines($Out, [string[]]@($result))

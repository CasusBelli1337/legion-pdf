# Runs a program in the VM's signed-in desktop session, the way a double-click would (a one-shot
# scheduled task, Interactive logon, limited rights: never elevated). The SSH session cannot show a
# window; this is how the installer, the installed app and the screenshot helper reach the screen.
# The same one-shot-task pattern any headless Windows proof uses to reach the desktop.
#   desk.ps1 -Exe <program> [-Arguments <text>] [-Name <task name>] [-Wait]
# -Wait blocks until the program exits (installer runs) and prints its exit code.
param(
  [Parameter(Mandatory = $true)] [string] $Exe,
  [string] $Arguments = '',
  [string] $Name = 'LegionPdfQaDesk',
  [switch] $Wait
)
$ErrorActionPreference = 'Stop'
$action = if ($Arguments) { New-ScheduledTaskAction -Execute $Exe -Argument $Arguments } else { New-ScheduledTaskAction -Execute $Exe }
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 2)
Register-ScheduledTask -TaskName $Name -Action $action -Principal $principal -Settings $settings -Force | Out-Null
try {
  Start-ScheduledTask -TaskName $Name
  if ($Wait) {
    Start-Sleep -Milliseconds 500
    while ((Get-ScheduledTask -TaskName $Name).State -eq 'Running') { Start-Sleep -Milliseconds 500 }
    "exit code: " + (Get-ScheduledTaskInfo -TaskName $Name).LastTaskResult
  } else {
    Start-Sleep 2
  }
} finally {
  Unregister-ScheduledTask -TaskName $Name -Confirm:$false
}

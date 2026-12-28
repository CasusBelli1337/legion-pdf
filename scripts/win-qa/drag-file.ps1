# Drags a file from an Explorer window onto Legion PDF's window with the real mouse (SendInput),
# the way an attorney drops a PDF on the app. Run it in the desktop session (desk.ps1 -Wait). It
# places Explorer on the left half of the screen and the app on the right half first, so neither
# covers the other; the file is found by name (wildcards allowed) in the Explorer window whose
# title contains -Folder's last part.
#   drag-file.ps1 -Out <file.txt> -Folder C:\Users\<user>\legion-qa\docs -Name 'second-exhibit.pdf'
param(
  [Parameter(Mandatory = $true)] [string] $Out,
  [Parameter(Mandatory = $true)] [string] $Folder,
  [Parameter(Mandatory = $true)] [string] $Name,
  [string] $App = 'Legion PDF'
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LegionMouse {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  public static void Down() { mouse_event(0x2, 0, 0, 0, UIntPtr.Zero); }
  public static void Up() { mouse_event(0x4, 0, 0, 0, UIntPtr.Zero); }
}
'@
[void][LegionMouse]::SetProcessDPIAware()
$A = [Windows.Automation.AutomationElement]
$T = [Windows.Automation.TreeScope]
$log = New-Object System.Collections.Generic.List[string]

function Place($window, [double] $x, [double] $w) {
  $screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $pattern = $null
  if ($window.TryGetCurrentPattern([Windows.Automation.WindowPattern]::Pattern, [ref]$pattern)) {
    $pattern.SetWindowVisualState([Windows.Automation.WindowVisualState]::Normal)
  }
  $move = $window.GetCurrentPattern([Windows.Automation.TransformPattern]::Pattern)
  $move.Move($screen.Width * $x, 0)
  $move.Resize($screen.Width * $w, $screen.Height)
}

$leaf = Split-Path $Folder -Leaf
$explorer = @($A::RootElement.FindAll($T::Children, [Windows.Automation.Condition]::TrueCondition) |
    Where-Object { $_.Current.ClassName -eq 'CabinetWClass' -and $_.Current.Name -like "*$leaf*" }) | Select-Object -First 1
if (-not $explorer) { throw "no Explorer window showing $leaf" }
$appProcess = Get-Process -Name $App | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
$appWindow = $A::FromHandle($appProcess.MainWindowHandle)
Place $explorer 0 0.45
Place $appWindow 0.45 0.55
Start-Sleep 1
$item = @($explorer.FindAll($T::Descendants, (New-Object Windows.Automation.PropertyCondition($A::ControlTypeProperty, [Windows.Automation.ControlType]::ListItem))) |
    Where-Object { $_.Current.Name -like $Name }) | Select-Object -First 1
if (-not $item) { throw "no item named $Name in the Explorer window" }
$from = $item.Current.BoundingRectangle
$to = $appWindow.Current.BoundingRectangle
$fx = [int]($from.Left + 30); $fy = [int]($from.Top + $from.Height / 2)
$tx = [int]($to.Left + $to.Width / 2); $ty = [int]($to.Top + $to.Height / 2)
$log.Add("drag '$($item.Current.Name)' from $fx,$fy to $tx,$ty")
[void][LegionMouse]::SetCursorPos($fx, $fy); Start-Sleep -Milliseconds 300
[LegionMouse]::Down(); Start-Sleep -Milliseconds 300
# Small steps first: Windows starts a drag only after the pointer leaves a few pixels' box.
for ($i = 1; $i -le 30; $i++) {
  [void][LegionMouse]::SetCursorPos([int]($fx + ($tx - $fx) * $i / 30), [int]($fy + ($ty - $fy) * $i / 30))
  Start-Sleep -Milliseconds 40
}
Start-Sleep -Milliseconds 500
[LegionMouse]::Up()
$log.Add('dropped')
[IO.File]::WriteAllLines($Out, [string[]]$log)

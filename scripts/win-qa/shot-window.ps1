# A picture of ONE program's own windows, even when another window covers them: on a person's
# laptop their windows are never moved or photographed. Runs INSIDE the desktop session.
#   shot-window.ps1 -Name 'Legion PDF' -Out C:\...\x.png [-Width 960 -Height 540] [-State minimized|restored]
# Also writes <Out>.txt: window title, outer rectangle, the screen's work area and the scale.
# -Width/-Height first resize the window to that OUTER size in logical pixels (what the app's own
# minimum is stated in), as dragging its corner would; Windows applies the program's own minimum.
param(
  [Parameter(Mandatory = $true)] [string] $Name,
  [Parameter(Mandatory = $true)] [string] $Out,
  [int] $Width = 0,
  [int] $Height = 0,
  [ValidateSet('', 'minimized', 'restored', 'maximized')] [string] $State = ''
)
Add-Type -AssemblyName System.Drawing, System.Windows.Forms
Add-Type -Namespace LegionQa -Name Win -MemberDefinition @'
[StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
[DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
[DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
[DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
'@
[void][LegionQa.Win]::SetProcessDpiAwarenessContext([IntPtr]-4)
$lines = @()
$found = @(Get-Process -Name $Name -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
if ($found.Count -eq 0) { [IO.File]::WriteAllText("$Out.txt", "no '$Name' window"); exit 1 }
foreach ($p in $found) {
  $h = $p.MainWindowHandle
  $scale = [LegionQa.Win]::GetDpiForWindow($h) / 96
  # Without taking the keyboard: 7 = minimised, 4 = restored, both "no activate".
  if ($State -eq 'minimized') { [void][LegionQa.Win]::ShowWindow($h, 7) }
  if ($State -eq 'restored') { [void][LegionQa.Win]::ShowWindow($h, 4) }
  if ($State -eq 'maximized') { [void][LegionQa.Win]::ShowWindow($h, 3) }
  if ($Width -gt 0) { [void][LegionQa.Win]::SetWindowPos($h, [IntPtr]::Zero, 0, 0, [int]($Width * $scale), [int]($Height * $scale), 0x16) }
  Start-Sleep -Milliseconds 1500
  $r = New-Object LegionQa.Win+RECT
  [void][LegionQa.Win]::GetWindowRect($h, [ref]$r)
  $area = [System.Windows.Forms.Screen]::FromHandle($h).WorkingArea
  $lines += "pid $($p.Id) '$($p.MainWindowTitle)' rect $($r.Left),$($r.Top) $($r.Right - $r.Left)x$($r.Bottom - $r.Top) px, scale $scale, work area $($area.X),$($area.Y) $($area.Width)x$($area.Height)"
  if ($State -eq 'minimized') { continue }
  $bitmap = New-Object System.Drawing.Bitmap ($r.Right - $r.Left), ($r.Bottom - $r.Top)
  $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
  $dc = $graphics.GetHdc()
  # 2 = PW_RENDERFULLCONTENT: without it a hardware-drawn window comes out black.
  [void][LegionQa.Win]::PrintWindow($h, $dc, 2)
  $graphics.ReleaseHdc($dc)
  $bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose(); $bitmap.Dispose()
}
[IO.File]::WriteAllLines("$Out.txt", [string[]]$lines)

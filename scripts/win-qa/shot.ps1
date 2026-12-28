# Saves a picture of the whole desktop session's screen (taskbar, installer, SmartScreen, dialogs:
# everything a CDP page screenshot cannot see). Must run INSIDE the desktop session:
#   desk.ps1 -Exe powershell.exe -Arguments '-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File shot.ps1 -Out C:\...\x.png' -Wait
param([Parameter(Mandatory = $true)] [string] $Out)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
# Physical pixels at any display scale, not the scaled-down logical size.
Add-Type -Namespace Win32 -Name Dpi -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
[void][Win32.Dpi]::SetProcessDPIAware()
$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$bitmap = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
$bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$graphics.Dispose()
$bitmap.Dispose()

# Reads or sets the primary display's resolution, for high-DPI QA: Windows only offers 150% on a
# screen big enough for it (the build VM's 1280 x 800 stops at 125%). ALWAYS set it back
# afterwards. Run it in the desktop session (desk.ps1 -Wait).
#   display-resolution.ps1 -Out <file.txt> [-Width 1920 -Height 1080]
param([Parameter(Mandatory = $true)] [string] $Out, [int] $Width = 0, [int] $Height = 0)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LegionScreen {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct DEVMODE {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string DeviceName;
    public short SpecVersion, DriverVersion, Size, DriverExtra; public int Fields;
    public int PositionX, PositionY, DisplayOrientation, DisplayFixedOutput;
    public short Color, Duplex, YResolution, TTOption, Collate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string FormName;
    public short LogPixels; public int BitsPerPel, PelsWidth, PelsHeight, DisplayFlags, DisplayFrequency;
    public int ICMMethod, ICMIntent, MediaType, DitherType, Reserved1, Reserved2, PanningWidth, PanningHeight;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string d, int mode, ref DEVMODE dm);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref DEVMODE dm, int flags);
  public static DEVMODE Current() { var dm = new DEVMODE(); dm.Size = (short)Marshal.SizeOf(dm); EnumDisplaySettings(null, -1, ref dm); return dm; }
  public static int Set(int w, int h) {
    var dm = Current(); dm.PelsWidth = w; dm.PelsHeight = h; dm.Fields = 0x80000 | 0x100000;
    return ChangeDisplaySettings(ref dm, 0);
  }
}
'@
$now = [LegionScreen]::Current()
$lines = @("resolution before: $($now.PelsWidth) x $($now.PelsHeight)")
if ($Width -gt 0) {
  $result = [LegionScreen]::Set($Width, $Height)
  Start-Sleep 2
  $after = [LegionScreen]::Current()
  $lines += "set $Width x $Height -> result $result (0 = done); now $($after.PelsWidth) x $($after.PelsHeight)"
}
[IO.File]::WriteAllLines($Out, [string[]]$lines)

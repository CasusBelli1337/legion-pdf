# Reads or sets the Windows display scale (100%, 125%, 150%, ...) of the primary display, live,
# the way Settings > System > Display > Scale does: no sign-out. For high-DPI QA; ALWAYS set it
# back afterwards (-Percent 100 on the VM). Run it in the desktop session (desk.ps1 -Wait).
# Uses DisplayConfigGetDeviceInfo / DisplayConfigSetDeviceInfo with the DPI-scale request types
# (-3 get, -4 set) that Settings itself uses; Windows does not document them.
#   display-scale.ps1 -Out <file.txt> [-Percent 150]
param([Parameter(Mandatory = $true)] [string] $Out, [int] $Percent = 0)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LegionDpi {
  [StructLayout(LayoutKind.Sequential)] public struct LUID { public uint Low; public int High; }
  [StructLayout(LayoutKind.Sequential)] public struct Header { public int Type; public int Size; public LUID Adapter; public uint Id; }
  [StructLayout(LayoutKind.Sequential)] public struct GetScale { public Header H; public int Min; public int Cur; public int Max; }
  [StructLayout(LayoutKind.Sequential)] public struct SetScale { public Header H; public int Rel; }
  [StructLayout(LayoutKind.Sequential)] public struct PathInfo {
    public LUID SrcAdapter; public uint SrcId; public uint SrcMode; public uint SrcFlags;
    public LUID TgtAdapter; public uint TgtId; public uint TgtMode; public uint Tech; public uint Rot;
    public uint Scal; public uint RefN; public uint RefD; public uint Order; public int Avail; public uint TgtFlags;
    public uint Flags;
  }
  [StructLayout(LayoutKind.Sequential)] public struct ModeInfo { public uint Kind; public uint Id; public LUID Adapter; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 48)] public byte[] Body; }
  [DllImport("user32.dll")] static extern int GetDisplayConfigBufferSizes(uint f, out uint p, out uint m);
  [DllImport("user32.dll")] static extern int QueryDisplayConfig(uint f, ref uint pn, [Out] PathInfo[] p, ref uint mn, [Out] ModeInfo[] m, IntPtr t);
  [DllImport("user32.dll")] static extern int DisplayConfigGetDeviceInfo(ref GetScale s);
  [DllImport("user32.dll")] static extern int DisplayConfigSetDeviceInfo(ref SetScale s);
  public static readonly int[] Steps = { 100, 125, 150, 175, 200, 225, 250, 300, 350, 400, 450, 500 };
  static PathInfo Primary() {
    uint pn, mn; GetDisplayConfigBufferSizes(2, out pn, out mn);
    var p = new PathInfo[pn]; var m = new ModeInfo[mn];
    int r = QueryDisplayConfig(2, ref pn, p, ref mn, m, IntPtr.Zero);
    if (r != 0 || pn == 0) throw new Exception("QueryDisplayConfig failed: " + r);
    return p[0];
  }
  // Settings counts in steps relative to the scale Windows recommends for this screen.
  public static int[] Read() {
    var p = Primary();
    var g = new GetScale(); g.H.Type = -3; g.H.Size = Marshal.SizeOf(g); g.H.Adapter = p.SrcAdapter; g.H.Id = p.SrcId;
    int r = DisplayConfigGetDeviceInfo(ref g);
    if (r != 0) throw new Exception("get scale failed: " + r);
    int recommended = Array.IndexOf(Steps, 100) - g.Min;
    return new int[] { Steps[recommended + g.Cur], Steps[recommended] };
  }
  public static void Write(int percent) {
    var p = Primary(); var g = new GetScale(); g.H.Type = -3; g.H.Size = Marshal.SizeOf(g); g.H.Adapter = p.SrcAdapter; g.H.Id = p.SrcId;
    DisplayConfigGetDeviceInfo(ref g);
    int recommended = Array.IndexOf(Steps, 100) - g.Min;
    var s = new SetScale(); s.H.Type = -4; s.H.Size = Marshal.SizeOf(s); s.H.Adapter = p.SrcAdapter; s.H.Id = p.SrcId;
    s.Rel = Array.IndexOf(Steps, percent) - recommended;
    int r = DisplayConfigSetDeviceInfo(ref s);
    if (r != 0) throw new Exception("set scale failed: " + r);
  }
}
'@
$before = [LegionDpi]::Read()
$lines = @("scale before: $($before[0])% (Windows recommends $($before[1])%)")
if ($Percent -gt 0) {
  [LegionDpi]::Write($Percent)
  Start-Sleep 2
  $lines += "scale now: $([LegionDpi]::Read()[0])%"
}
[IO.File]::WriteAllLines($Out, [string[]]$lines)

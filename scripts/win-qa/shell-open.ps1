# Opens a file the way Explorer does when the attorney picks Legion PDF in "Open with" (or
# double-clicks a PDF once Legion PDF is the default app): ShellExecuteEx with the "PDF Document"
# class, so Windows itself reads the class's registered command (`"...\Legion PDF.exe" -- "%1"`)
# and starts it. Run it in the desktop session (desk.ps1, without -Wait). -Path may be a wildcard,
# so names with characters an SSH command line mangles (O'Brien – déposition.pdf) still arrive.
# -Verb LegionPDF.Combine -Class none runs Explorer's "Combine in Legion PDF" verb instead.
#   shell-open.ps1 -Path 'C:\Users\<user>\legion-qa\docs\O*position.pdf' [-Class 'PDF Document'] [-Verb open]
param([Parameter(Mandatory = $true)] [string] $Path, [string] $Class = 'PDF Document', [string] $Verb = 'open')
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class LegionShell {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct Info {
    public int cbSize; public uint fMask; public IntPtr hwnd; public string lpVerb; public string lpFile;
    public string lpParameters; public string lpDirectory; public int nShow; public IntPtr hInstApp;
    public IntPtr lpIDList; public string lpClass; public IntPtr hkeyClass; public uint dwHotKey;
    public IntPtr hIcon; public IntPtr hProcess;
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool ShellExecuteExW(ref Info info);
  // SEE_MASK_CLASSNAME 0x1: use lpClass's verbs, as "Open with" does for the app the user picked.
  public static int Open(string file, string cls, string verb) {
    var info = new Info(); info.cbSize = Marshal.SizeOf(info); info.lpVerb = verb;
    info.lpFile = file; info.nShow = 1;
    if (cls != "" && cls != "none") { info.fMask = 0x1; info.lpClass = cls; }
    return ShellExecuteExW(ref info) ? 0 : Marshal.GetLastWin32Error();
  }
}
'@
$file = @(Get-Item -Path $Path)
if ($file.Count -ne 1) { throw "expected one file for $Path, found $($file.Count)" }
$error32 = [LegionShell]::Open($file[0].FullName, $Class, $Verb)
if ($error32 -ne 0) { throw "ShellExecuteEx failed for $($file[0].FullName): $error32" }
"'$Verb' with class '$Class': $($file[0].FullName)"

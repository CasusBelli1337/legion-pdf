# Reads, and optionally drives, a window in the desktop session through UI Automation: the NSIS
# installer's and uninstaller's pages, SmartScreen, the print dialog, the app's own window. Must
# run INSIDE the desktop session (desk.ps1). Writes every named control it can see to -Out, so a
# page's wording is evidence, not memory.
#   uia.ps1 -Out <file.txt> -Process <name>[,<name>] [-Window <title part>] [-Keys <keys>]
#           [-SetName <name> -ValueFile <file>] [-Dialog]
#           [-Untick <name>] [-Press <name>] [-PressLike <wildcard>] [-Maximize | -Minimize] [-CloseWindow]
param(
  [Parameter(Mandatory = $true)] [string] $Out,
  [Parameter(Mandatory = $true)] [string] $Process,
  [string] $Window = '',
  [string] $Press = '',
  # The first enabled control whose name matches a wildcard ('second-exhibit.pdf*' for a recent file).
  [string] $PressLike = '',
  # Which of several enabled controls with that name: the toolbar and a strip can both have "Print".
  [int] $Nth = 1,
  [string] $Untick = '',
  # Keys for whatever has the focus, in SendKeys notation ({ESC}, %{F4}); before any -Press.
  [string] $Keys = '',
  # Keys read from a file, for text with spaces (a long path) that a command line would split.
  [string] $KeysFile = '',
  # Gives this control the keyboard focus first, so -Keys type into it (a text box, by name).
  [string] $Focus = '',
  # Puts a file's text into a named box through UI Automation, with no keystrokes at all: on a
  # person's own laptop a sent key could land in THEIR window.
  [string] $SetName = '',
  [string] $ValueFile = '',
  # Look only inside the program's own native dialogs (Save As), not in its page: both have "Save".
  [switch] $Dialog,
  # Closes the window the way its X button does (the app's own close checks then run).
  [switch] $CloseWindow,
  [switch] $Maximize,
  [switch] $Minimize
)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [Windows.Automation.AutomationElement]
$lines = New-Object System.Collections.Generic.List[string]
# NSIS draws its buttons and tick boxes as plain Win32 controls that UI Automation shows as panes
# with no Invoke pattern: those get the message a mouse click would send (BM_CLICK), which needs
# no keyboard focus (a key sent without focus can land on the taskbar's Start button).
Add-Type -Namespace LegionQa -Name Win32 -MemberDefinition @'
[DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
[DllImport("user32.dll", CharSet = CharSet.Unicode, EntryPoint = "SendMessageW")] public static extern IntPtr GetText(IntPtr h, uint m, IntPtr size, System.Text.StringBuilder text);
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
'@
# Physical pixels, the same ones UI Automation reports, at any display scale.
[void][LegionQa.Win32]::SetProcessDPIAware()

# Top-level windows of the process; some (SmartScreen) sit deeper in the tree than the desktop's
# direct children, so fall back to every window the process owns anywhere.
function Windows-Of {
  $found = @()
  foreach ($p in Get-Process -Name ($Process -split ',') -ErrorAction SilentlyContinue) {
    $cond = New-Object Windows.Automation.PropertyCondition($A::ProcessIdProperty, $p.Id)
    $top = @($A::RootElement.FindAll([Windows.Automation.TreeScope]::Children, $cond))
    if ($top.Count -eq 0) {
      $top = @($A::RootElement.FindAll([Windows.Automation.TreeScope]::Descendants, $cond) |
          Where-Object { $_.Current.ControlType -eq [Windows.Automation.ControlType]::Window } | Select-Object -First 1)
    }
    $found += $top
  }
  if ($Window) { $found = @($found | Where-Object { $_.Current.Name -like "*$Window*" }) }
  if ($Dialog) {
    $isDialog = New-Object Windows.Automation.PropertyCondition($A::ClassNameProperty, '#32770')
    $found = @($found | ForEach-Object { if ($_.Current.ClassName -eq '#32770') { $_ } else { $_.FindAll([Windows.Automation.TreeScope]::Descendants, $isDialog) } })
  }
  $found
}

function Named([string] $name, [switch] $Like) {
  foreach ($w in Windows-Of) {
    $hit = @($w.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition) |
        Where-Object { ($(if ($Like) { $_.Current.Name -like $name } else { $_.Current.Name -eq $name })) -and $_.Current.IsEnabled }) | Select-Object -Skip ($Nth - 1) -First 1
    if ($hit) { return $hit }
  }
  $null
}

if ($Untick) {
  $box = Named $Untick
  $hwnd = if ($box) { [IntPtr]$box.Current.NativeWindowHandle } else { [IntPtr]::Zero }
  if ($hwnd -ne [IntPtr]::Zero) {
    # BM_GETCHECK 0xF0: 1 = ticked; BM_CLICK 0xF5 flips it.
    if ([LegionQa.Win32]::SendMessage($hwnd, 0x00F0, [IntPtr]::Zero, [IntPtr]::Zero) -eq [IntPtr]1) {
      [void][LegionQa.Win32]::SendMessage($hwnd, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
    }
    $lines.Add("unticked: $Untick (now $([LegionQa.Win32]::SendMessage($hwnd, 0x00F0, [IntPtr]::Zero, [IntPtr]::Zero)))")
  } else { $lines.Add("no tick box named '$Untick'") }
}
function Press-Element($target) {
  $invoke = $null
  if ($target.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$invoke)) {
    $invoke.Invoke()
    return 'invoked'
  }
  # A web page's toggle button (aria-pressed) offers Toggle, a menu button ExpandCollapse.
  $toggle = $null
  if ($target.TryGetCurrentPattern([Windows.Automation.TogglePattern]::Pattern, [ref]$toggle)) {
    $toggle.Toggle()
    return 'toggled'
  }
  $select = $null
  if ($target.TryGetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern, [ref]$select)) {
    $select.Select()
    return 'selected'
  }
  $expand = $null
  if ($target.TryGetCurrentPattern([Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$expand)) {
    $expand.Expand()
    return 'expanded'
  }
  $hwnd = [IntPtr]$target.Current.NativeWindowHandle
  if ($hwnd -eq [IntPtr]::Zero) {
    # A control that offers no pattern (some web buttons): a real left click on its middle.
    $box = $target.Current.BoundingRectangle
    if ($box.IsEmpty) { return 'NOT pressed: no pattern, no window handle, no place on screen' }
    [void][LegionQa.Win32]::SetCursorPos([int]($box.Left + $box.Width / 2), [int]($box.Top + $box.Height / 2))
    Start-Sleep -Milliseconds 150
    [LegionQa.Win32]::mouse_event(0x2, 0, 0, 0, [UIntPtr]::Zero)
    [LegionQa.Win32]::mouse_event(0x4, 0, 0, 0, [UIntPtr]::Zero)
    return 'clicked with the mouse'
  }
  [void][LegionQa.Win32]::SendMessage($hwnd, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
  'clicked (BM_CLICK)'
}
if ($Focus) {
  $field = Named $Focus
  if ($field) { $field.SetFocus(); $lines.Add("focused: $Focus"); Start-Sleep -Milliseconds 300 } else { $lines.Add("nothing to focus named '$Focus'") }
}
# Fills the box and reads it back. A press asked for in the same call is dropped when the text is
# not there: on 2026-12-27 a Save As pressed with an unfilled name wrote to its owner's own folder.
if ($SetName) {
  $text = (Get-Content -LiteralPath $ValueFile -Raw).TrimEnd("`r", "`n")
  $box = $null
  $any = [Windows.Automation.Condition]::TrueCondition
  foreach ($w in Windows-Of) {
    foreach ($e in @($w.FindAll([Windows.Automation.TreeScope]::Descendants, $any))) {
      if ($e.Current.Name -ne $SetName) { continue }
      # The name box is a combo box; the text sits in the plain Edit control inside it.
      $edits = @($e) + @($e.FindAll([Windows.Automation.TreeScope]::Descendants, $any)) | Where-Object { $_.Current.ClassName -eq 'Edit' }
      if (-not $box -and $edits) { $box = @($edits)[0] }
    }
  }
  $now = ''
  if ($box) {
    $hwnd = [IntPtr]$box.Current.NativeWindowHandle
    # Select all (EM_SETSEL), then WM_CHAR to this one control: the dialog hears typing, which it
    # needs (a bare WM_SETTEXT shows the new name and saves under the old one), and no other
    # window can receive it.
    [void][LegionQa.Win32]::SendMessage($hwnd, 0x00B1, [IntPtr]::Zero, [IntPtr]-1)
    foreach ($c in $text.ToCharArray()) { [void][LegionQa.Win32]::SendMessage($hwnd, 0x0102, [IntPtr][int]$c, [IntPtr]::Zero) }
    Start-Sleep -Milliseconds 300
    $read = New-Object System.Text.StringBuilder 1024
    [void][LegionQa.Win32]::GetText($hwnd, 0x000D, [IntPtr]1024, $read)
    $now = $read.ToString()
  }
  if ($now -eq $text) { $lines.Add("set: $SetName = $now") } else {
    $lines.Add("NOT set: '$SetName' reads '$now'; nothing pressed")
    $Press = ''; $PressLike = ''
  }
  Start-Sleep -Milliseconds 400
}
if ($KeysFile) { $Keys = (Get-Content -LiteralPath $KeysFile -Raw).TrimEnd("`r", "`n") }
if ($Keys) {
  Add-Type -AssemblyName System.Windows.Forms
  [System.Windows.Forms.SendKeys]::SendWait($Keys)
  $lines.Add("sent keys: $Keys")
  Start-Sleep 1
}
if ($Press -or $PressLike) {
  $target = if ($Press) { Named $Press } else { Named $PressLike -Like }
  if ($PressLike) { $Press = $PressLike }
  if ($target) {
    $how = Press-Element $target
    $lines.Add("pressed: $Press ($how)")
    Start-Sleep 2
  } else { $lines.Add("nothing to press named '$Press'") }
}
if ($Maximize -or $Minimize) {
  $state = if ($Maximize) { 'Maximized' } else { 'Minimized' }
  foreach ($w in Windows-Of) {
    $pattern = $null
    if ($w.TryGetCurrentPattern([Windows.Automation.WindowPattern]::Pattern, [ref]$pattern)) {
      $pattern.SetWindowVisualState([Windows.Automation.WindowVisualState]::$state)
      $lines.Add("$($state.ToLower()): '$($w.Current.Name)'")
    }
  }
  Start-Sleep 2
}
if ($CloseWindow) {
  foreach ($w in Windows-Of) {
    $pattern = $null
    if ($w.TryGetCurrentPattern([Windows.Automation.WindowPattern]::Pattern, [ref]$pattern)) {
      $pattern.Close()
      $lines.Add("closed window: '$($w.Current.Name)'")
    }
  }
  Start-Sleep 2
}
foreach ($w in Windows-Of) {
  $lines.Add("window: '$($w.Current.Name)' ($($w.Current.ClassName))")
  foreach ($e in $w.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)) {
    if ($e.Current.Name -and -not $e.Current.IsOffscreen) {
      $kind = $e.Current.ControlType.ProgrammaticName.Replace('ControlType.', '')
      $state = if ($e.Current.IsEnabled) { '' } else { ' (disabled)' }
      $lines.Add("  [$kind] $($e.Current.Name)$state")
    }
  }
}
[IO.File]::WriteAllLines($Out, [string[]]$lines)

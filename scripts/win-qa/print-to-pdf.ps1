# Makes a PDF the way an attorney's own Windows makes one: text printed through the "Microsoft
# Print to PDF" printer (GDI+, Times New Roman 12 pt, fictional parties), with no dialog.
# QA for on-page text editing of such files (the owner saw a huge font in the edit box on
# Windows). Run it in the desktop session (desk.ps1 -Wait); the printer needs the user's session.
#   print-to-pdf.ps1 -Out C:\...\printed.pdf
param([Parameter(Mandatory = $true)] [string] $Out)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$paragraphs = @(
  'SUPERIOR COURT OF THE STATE OF CALIFORNIA, COUNTY OF SANTA CLARA',
  'DANIEL R. ASHFORD, Plaintiff, v. NORTHWIND LOGISTICS, INC., Defendant.',
  'Plaintiff Daniel R. Ashford respectfully submits this declaration in support of his motion to compel further responses to the first set of special interrogatories. The responses served on November 3 were evasive and incomplete, and the meet-and-confer letter of November 10 went unanswered.',
  'I declare under penalty of perjury under the laws of the State of California that the foregoing is true and correct. Executed on December 14, 2026, at San Jose, California.'
)
$doc = New-Object System.Drawing.Printing.PrintDocument
$doc.PrinterSettings.PrinterName = 'Microsoft Print to PDF'
if (-not $doc.PrinterSettings.IsValid) { throw 'the Microsoft Print to PDF printer is not installed' }
$doc.PrinterSettings.PrintToFile = $true
$doc.PrinterSettings.PrintFileName = $Out
$doc.DocumentName = 'Ashford declaration'
$font = New-Object System.Drawing.Font('Times New Roman', 12)
$doc.add_PrintPage({
    param($sender, $page)
    $box = $page.MarginBounds
    $y = [single]$box.Top
    foreach ($text in $paragraphs) {
      $area = New-Object System.Drawing.RectangleF([single]$box.Left, $y, [single]$box.Width, [single]400)
      $size = $page.Graphics.MeasureString($text, $font, [int]$box.Width)
      $page.Graphics.DrawString($text, $font, [System.Drawing.Brushes]::Black, $area)
      $y += $size.Height + 14
    }
    $page.HasMorePages = $false
  })
$doc.Print()
$deadline = (Get-Date).AddSeconds(30)
while (-not (Test-Path $Out) -or (Get-Item $Out).Length -eq 0) {
  if ((Get-Date) -gt $deadline) { throw "no PDF at $Out after 30 s" }
  Start-Sleep -Milliseconds 300
}
"printed: $Out ($((Get-Item $Out).Length) bytes)"

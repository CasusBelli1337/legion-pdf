# Makes a PDF the way an attorney's Word does: File > Save as > PDF (Word's own exporter, through
# COM). QA for on-page text editing and Remove hidden information on Word-made files. Run it in
# the desktop session (desk.ps1 -Wait), where Word is signed in; it closes the copy of Word it
# started.
#   word-save-pdf.ps1 -In C:\...\letter.docx -Out C:\...\letter.pdf
param([Parameter(Mandatory = $true)] [string] $In, [Parameter(Mandatory = $true)] [string] $Out)
$ErrorActionPreference = 'Stop'
$word = New-Object -ComObject Word.Application
try {
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open($In, $false, $true)
  # 17 = wdFormatPDF
  $doc.SaveAs2($Out, 17)
  $doc.Close($false)
} finally {
  $word.Quit()
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($word)
}
"saved: $Out ($((Get-Item -LiteralPath $Out).Length) bytes)"

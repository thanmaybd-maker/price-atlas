$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path -Parent $PSScriptRoot
$backupDocx = Join-Path $repoRoot 'data\backups\reports-backup\Price Atlas - BCS501 Report.docx'
$targetDocx = Join-Path $repoRoot 'Reports\Price Atlas - BCS501 Report.docx'
$targetPdf  = Join-Path $repoRoot 'Reports\Price Atlas - BCS501 Report.pdf'
$diagramPng = Join-Path $repoRoot 'docs\diagrams\agile-scrum-xp.png'
$jsonPath   = Join-Path $PSScriptRoot 'bcs501-report-content.json'

if (-not (Test-Path $backupDocx)) { throw "Backup DOCX missing: $backupDocx" }
if (-not (Test-Path $diagramPng)) { throw "Agile diagram PNG missing: $diagramPng" }

$data = [System.IO.File]::ReadAllText($jsonPath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json

# Restore clean backup first so every run is idempotent
Copy-Item -Path $backupDocx -Destination $targetDocx -Force

$word = $null
$doc = $null

function Set-ParagraphText($para, [string]$text) {
  $r = $para.Range
  $r.MoveEnd(1, -1) | Out-Null # exclude trailing paragraph mark \r
  $r.Text = $text
}

function Append-ParagraphText($doc, $para, [string]$text) {
  $endPos = [Math]::Max($para.Range.Start, $para.Range.End - 1)
  $r = $doc.Range($endPos, $endPos)
  $r.Text = $text
}

function Insert-ParagraphAfter($doc, $para, [string]$text, [string]$styleName = 'Normal') {
  $para.Range.InsertParagraphAfter()
  $newP = $para.Next()
  if ($styleName) {
    try { $newP.Style = $styleName } catch {}
  }
  if ($text.Length -gt 0) {
    Set-ParagraphText $newP $text
  }
  return $newP
}

function Set-CellText($cell, [string]$text, [bool]$bold = $false, [double]$fontSize = 9.0) {
  $cell.Range.Text = $text
  $cell.Range.Font.Name = 'Calibri'
  $cell.Range.Font.Size = $fontSize
  $cell.Range.Font.Bold = if ($bold) { 1 } else { 0 }
}

function Style-Table($tbl, $rows, [double]$fontSize = 9.0) {
  $tbl.Borders.Enable = 1
  $tbl.AllowAutoFit = $true
  for ($r = 0; $r -lt $rows.Count; $r++) {
    $isHeader = ($r -eq 0)
    $rowCells = $rows[$r]
    for ($c = 0; $c -lt $rowCells.Count; $c++) {
      $cell = $tbl.Cell($r + 1, $c + 1)
      Set-CellText $cell $rowCells[$c] $isHeader $fontSize
      if ($isHeader) {
        $cell.Shading.BackgroundPatternColor = 15987699 # #F3F3F3
      }
    }
  }
}

function Find-ParagraphByText($doc, [string]$needle, [int]$minCharPos = 0) {
  $startPos = if ($minCharPos -gt 0) { [Math]::Min($minCharPos, $doc.Content.End) } else { 0 }
  $rng = $doc.Range($startPos, $doc.Content.End)
  $find = $rng.Find
  $find.ClearFormatting()
  $find.Text = $needle
  $find.Forward = $true
  $find.Wrap = 0 # wdFindStop
  $find.MatchWildcards = $false
  $find.MatchCase = $true
  if ($find.Execute()) {
    return $rng.Paragraphs.Item(1)
  }
  return $null
}

try {
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open($targetDocx)
  $word.ScreenUpdating = $false

  # Locate Section 1 body first so $bodyOffset skips Cover Page, TOC, List of Figures & List of Tables
  $introPara = Find-ParagraphByText $doc 'A buyer looking for a black 256 GB phone' 0
  if (-not $introPara) { throw 'Could not find Section 1 opening paragraph' }
  $bodyOffset = $introPara.Range.Start
  Append-ParagraphText $doc $introPara $data.a1.introAppend
  Write-Output 'Applied A1 Introduction insert'

  # --- A2: SRS Opening Paragraph + QFD Table 2.1b + ISO 9126 Table 2.2 ---
  $srsPara = Find-ParagraphByText $doc 'The system serves buyers comparing offers' $bodyOffset
  if (-not $srsPara) { throw 'Could not find Section 2.1 opening paragraph' }
  Set-ParagraphText $srsPara $data.a2.srsOpening

  $afterT21 = Find-ParagraphByText $doc 'A separate back-in-stock alert is a proposed extension' $bodyOffset
  if (-not $afterT21) { throw 'Could not find post-Table 2.1 paragraph' }
  $qfdCap = Insert-ParagraphAfter $doc $afterT21 $data.a2.qfdCaption 'Caption'
  $qfdHolder = Insert-ParagraphAfter $doc $qfdCap '' 'Normal'
  $qfdAnchor = $qfdHolder.Range
  $qfdAnchor.Collapse(1) | Out-Null
  $qfdTbl = $doc.Tables.Add($qfdAnchor, $data.a2.qfdRows.Count, 2)
  Style-Table $qfdTbl $data.a2.qfdRows 9.0
  Write-Output 'Applied A2 SRS opening and QFD Table 2.1b'

  $isoTbl = $null
  foreach ($t in $doc.Tables) {
    if ($t.Columns.Count -ge 2 -and $t.Cell(1, 2).Range.Text.Trim() -like '*Quality requirement*') {
      $isoTbl = $t
      break
    }
  }
  if (-not $isoTbl) { throw 'Could not locate Table 2.2 (ISO 9126)' }
  while ($isoTbl.Rows.Count -lt $data.a2.isoRows.Count) { $isoTbl.Rows.Add() | Out-Null }
  while ($isoTbl.Rows.Count -gt $data.a2.isoRows.Count) { $isoTbl.Rows.Item($isoTbl.Rows.Count).Delete() }
  Style-Table $isoTbl $data.a2.isoRows 9.0
  Write-Output 'Updated Table 2.2 with ISO 9126 characteristics'

  # --- A3: Section 4 Agile Methodology + Diagram Figure 4.1 + Table 4.1 Sprint 5 row ---
  $ag1 = Find-ParagraphByText $doc 'Agile development uses frequent feedback' $bodyOffset
  $ag2 = Find-ParagraphByText $doc 'The team recorded the review on a Kanban board' $bodyOffset
  $ag3 = Find-ParagraphByText $doc 'Scrum would add a Sprint Goal' $bodyOffset
  if (-not $ag1 -or -not $ag2 -or -not $ag3) { throw 'Could not find Section 4 Agile paragraphs' }
  Set-ParagraphText $ag1 $data.a3.paragraphs[0]
  Set-ParagraphText $ag2 $data.a3.paragraphs[1]
  Set-ParagraphText $ag3 $data.a3.paragraphs[2]

  $fig41Cap = Find-ParagraphByText $doc 'Figure 4.1' $bodyOffset
  if (-not $fig41Cap) { throw 'Could not find Figure 4.1 caption' }
  $imgPara = $fig41Cap.Previous()
  while ($imgPara -and $imgPara.Range.InlineShapes.Count -eq 0 -and $imgPara.Range.Text.Trim().Length -eq 0) {
    $imgPara = $imgPara.Previous()
  }
  if ($imgPara -and $imgPara.Range.InlineShapes.Count -gt 0) {
    $imgPara.Range.InlineShapes.Item(1).Delete()
    $picRng = $imgPara.Range
    $picRng.Collapse(1) | Out-Null
    $newShape = $picRng.InlineShapes.AddPicture($diagramPng, $false, $true)
    $newShape.LockAspectRatio = -1
    $newShape.Width = 420
  } else {
    throw 'Could not find Figure 4.1 inline picture'
  }
  Set-ParagraphText $fig41Cap $data.a3.figureCaption

  $t41 = $null
  foreach ($t in $doc.Tables) {
    if ($t.Cell(1, 1).Range.Text.Trim() -like '*Period in 2026*') { $t41 = $t; break }
  }
  if ($t41) {
    $newRow = $t41.Rows.Add()
    for ($c = 0; $c -lt 3; $c++) {
      Set-CellText $newRow.Cells.Item($c + 1) $data.a3.sprint5Row[$c] $false 9.0
    }
  }
  Write-Output 'Applied A3 Agile Methodology section and embedded Scrum+XP PNG'

  # --- A4: Syllabus tags on Figure captions, State lifecycles, CRC Cards Table 6.3b & Schema cardinalities ---
  foreach ($tag in $data.a4.captionTags) {
    $hit = Find-ParagraphByText $doc $tag.find $bodyOffset
    if ($hit) { Set-ParagraphText $hit $tag.replace }
  }

  $stPara = Find-ParagraphByText $doc 'A rule persists across observations.' $bodyOffset
  if ($stPara) { Append-ParagraphText $doc $stPara $data.a4.stateLifecycleAppend }

  $fig67Para = Find-ParagraphByText $doc 'The lower diagram shows selected operations.' $bodyOffset
  if ($fig67Para) {
    $crcCapP = Insert-ParagraphAfter $doc $fig67Para $data.a4.crcCaption 'Caption'
    $crcHolder = Insert-ParagraphAfter $doc $crcCapP '' 'Normal'
    $crcAnchor = $crcHolder.Range
    $crcAnchor.Collapse(1) | Out-Null
    $crcTbl = $doc.Tables.Add($crcAnchor, $data.a4.crcRows.Count, 3)
    Style-Table $crcTbl $data.a4.crcRows 9.0
  }

  $schPara = Find-ParagraphByText $doc 'The live database uses the atlas schema.' $bodyOffset
  if ($schPara) { Append-ParagraphText $doc $schPara $data.a4.schemaCardinalityAppend }
  Write-Output 'Applied A4 figure tags, state lifecycles, CRC table and cardinalities'

  # --- A5: Table 5.2 verified Vitest metrics & Section 7 SMART expected outcomes ---
  $t52 = $null
  foreach ($t in $doc.Tables) {
    if ($t.Cell(1, 1).Range.Text.Trim() -like '*Local test file*') { $t52 = $t; break }
  }
  if ($t52) {
    while ($t52.Rows.Count -lt $data.a5.table52Rows.Count) { $t52.Rows.Add() | Out-Null }
    while ($t52.Rows.Count -gt $data.a5.table52Rows.Count) { $t52.Rows.Item($t52.Rows.Count).Delete() }
    Style-Table $t52 $data.a5.table52Rows 9.0
  }
  $t52Note = Find-ParagraphByText $doc 'Local Vitest run,' $bodyOffset
  if ($t52Note) { Set-ParagraphText $t52Note $data.a5.table52Note }

  $evalEnd = Find-ParagraphByText $doc 'New retailer coverage requires a separate check' $bodyOffset
  if ($evalEnd) {
    $shPara = Insert-ParagraphAfter $doc $evalEnd $data.a5.smartHeading 'Heading 2'
    Insert-ParagraphAfter $doc $shPara $data.a5.smartParagraph 'Normal' | Out-Null
  }
  Write-Output 'Applied A5 Table 5.2 updates and SMART expected outcomes'

  # --- A6: References (Pressman [7] update + Hughes [16] added) & Implementation Locators ---
  $r7 = Find-ParagraphByText $doc 'R. S. Pressman. Software Engineering' $bodyOffset
  if ($r7) {
    Set-ParagraphText $r7 $data.a6.ref7Updated
    Insert-ParagraphAfter $doc $r7 $data.a6.ref16Added 'Normal' | Out-Null
  }

  $r15 = Find-ParagraphByText $doc 'Local verification record.' $bodyOffset
  if ($r15) { Set-ParagraphText $r15 $data.a6.ref15Updated }

  $locComp = Find-ParagraphByText $doc 'Comparison and alerts.' $bodyOffset
  if ($locComp) { Set-ParagraphText $locComp $data.a6.locatorQueryFallback }

  $locReview = Find-ParagraphByText $doc 'Review materials.' $bodyOffset
  if ($locReview) {
    Insert-ParagraphAfter $doc $locReview $data.a6.locatorTestsAndDocs 'Normal' | Out-Null
  }
  Write-Output 'Applied A6 Hughes/Pressman references and Implementation locators'

  # --- Update TOC / Lists cleanly without modal dialogs, save DOCX & export PDF ---
  Write-Output 'Updating TablesOfContents & TablesOfFigures...'
  foreach ($toc in $doc.TablesOfContents) { $toc.Update() }
  foreach ($tof in $doc.TablesOfFigures) { $tof.Update() }
  Write-Output 'Saving DOCX...'
  $doc.Save()
  $pageCount = $doc.ComputeStatistics(2)
  $doc.Close($false)
  $doc = $null
  $word.Quit()
  $word = $null
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()

  Write-Output 'Exporting PDF via fresh Word session...'
  $word = New-Object -ComObject Word.Application
  $word.Visible = $false
  $word.DisplayAlerts = 0
  $doc = $word.Documents.Open($targetDocx, $false, $true)
  $tempPdf = [System.IO.Path]::Combine([System.IO.Path]::GetTempPath(), "price-atlas-bcs501-export.pdf")
  $doc.ExportAsFixedFormat($tempPdf, 17, $false, 0, 0, 1, 1, 0, $false, $true, 0, $true, $true, $false)
  Copy-Item $tempPdf $targetPdf -Force
  Remove-Item $tempPdf -Force -ErrorAction SilentlyContinue
  Write-Output "Saved DOCX and exported PDF cleanly ($pageCount total document pages)"
}
finally {
  if ($doc) {
    try { $doc.Close($false) } catch {}
  }
  if ($word) {
    try { $word.Quit() } catch {}
  }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
}

# OceanFinder: one-line install for Windows. Press the Windows key + R, paste this line and press Enter:
#   conhost --headless powershell -c "irm https://raw.githubusercontent.com/kipoikibo995-sys/oceanfinder-owenbennet/claude/oceanfinder-plugin/install.ps1 | iex"
# It downloads OceanFinder, then runs the same setup as "START (Windows).bat": no zip to unpack, no black window,
# no "Windows protected your PC" prompt. The same line also updates a copy that is already installed.
# Nothing is installed outside your user folder. (Keep this file plain ASCII: it is read straight from the web.)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$Repo = 'kipoikibo995-sys/oceanfinder-owenbennet'
$Branch = 'claude/oceanfinder-plugin'
$Tmp = Join-Path $env:TEMP ('of-' + [guid]::NewGuid().ToString('N').Substring(0, 6))
$Src = Join-Path $Tmp 'OceanFinder'
$Zip = Join-Path $Tmp 'app.zip'

# a small window while the app downloads (a few seconds); the setup window of start.ps1 takes over after it
$bg = [System.Drawing.Color]::FromArgb(29, 26, 43)
$form = New-Object System.Windows.Forms.Form
$form.Text = 'OceanFinder'
$form.ClientSize = New-Object System.Drawing.Size(460, 150)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedSingle'
$form.MaximizeBox = $false
$form.BackColor = $bg
$form.TopMost = $true
function New-InstallLabel($text, $size, $color, $y, $bold) {
  $l = New-Object System.Windows.Forms.Label
  $l.Text = $text; $l.ForeColor = $color; $l.BackColor = $bg; $l.AutoSize = $false
  $l.Location = New-Object System.Drawing.Point(30, $y); $l.Size = New-Object System.Drawing.Size(400, 36)
  $style = if ($bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
  $l.Font = New-Object System.Drawing.Font('Segoe UI', $size, $style)
  $form.Controls.Add($l); return $l
}
$null = New-InstallLabel 'OceanFinder' 18 ([System.Drawing.Color]::FromArgb(250, 198, 101)) 20 $true
$status = New-InstallLabel 'Downloading OceanFinder...' 11 ([System.Drawing.Color]::White) 66 $true
$null = New-InstallLabel 'A few seconds. The setup window opens by itself.' 9 ([System.Drawing.Color]::FromArgb(185, 180, 205)) 102 $false
function Wait-Pump([int]$ms = 120) { $t = [DateTime]::Now.AddMilliseconds($ms); while ([DateTime]::Now -lt $t) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 30 } }
$form.Show(); $form.Activate(); Wait-Pump 60

try {
  New-Item -ItemType Directory -Force -Path $Src | Out-Null
  $task = (New-Object System.Net.WebClient).DownloadFileTaskAsync("https://codeload.github.com/$Repo/zip/refs/heads/$Branch", $Zip)
  while (-not $task.IsCompleted) { Wait-Pump 150 }
  if ($task.IsFaulted) { throw $task.Exception.InnerException }

  $status.Text = 'Unpacking...'; Wait-Pump 60
  $tar = Join-Path $env:WINDIR 'System32\tar.exe'
  if (Test-Path $tar) {
    $p = Start-Process $tar -ArgumentList ('-xf "' + $Zip + '" -C "' + $Src + '" --strip-components 1') -WindowStyle Hidden -PassThru
    while (-not $p.HasExited) { Wait-Pump 100 }
  }
  if (-not (Test-Path (Join-Path $Src 'bin\start.ps1'))) {
    # no tar on this Windows (before 2018), or tar could not use this folder: the slower built-in way
    Expand-Archive $Zip -DestinationPath $Tmp -Force
    $Src = Get-ChildItem $Tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'bin\start.ps1') } | Select-Object -First 1 -ExpandProperty FullName
    if (-not $Src) { throw 'The download is incomplete.' }
  }
  Remove-Item $Zip -Force -ErrorAction SilentlyContinue
  # files that are only for the developers (the download zip does not have them either)
  foreach ($x in 'HUONG DAN CAI DAT.txt', 'README.md', 'office\koji-oceanfinder.patch', 'brand', '.gitignore', '.gitattributes') {
    Remove-Item (Join-Path $Src $x) -Recurse -Force -ErrorAction SilentlyContinue
  }

  # the same start as "START (Windows).bat": setup with its own window, no console. Always the 64-bit PowerShell.
  $sys = Join-Path $env:WINDIR 'System32'
  if (-not [Environment]::Is64BitProcess -and (Test-Path (Join-Path $env:WINDIR 'sysnative\conhost.exe'))) { $sys = Join-Path $env:WINDIR 'sysnative' }
  $setup = Start-Process (Join-Path $sys 'conhost.exe') -PassThru -ArgumentList ('--headless "' + (Join-Path $sys 'WindowsPowerShell\v1.0\powershell.exe') + '" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $Src 'bin\start.ps1') + '"')
  Wait-Pump 1500
  $form.Close()
  $setup.WaitForExit()
} catch {
  try { $form.Close() } catch {}
  [void][System.Windows.Forms.MessageBox]::Show("OceanFinder could not be downloaded.`n`n" + $_.Exception.Message + "`n`nCheck your internet connection and try the same line again. If it keeps happening, download the zip from your OceanFinder download page instead.", 'OceanFinder')
} finally {
  Remove-Item $Tmp -Recurse -Force -ErrorAction SilentlyContinue
}

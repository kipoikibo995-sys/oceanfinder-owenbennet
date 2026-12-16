# OceanFinder launcher (Windows). Opened by "START (Windows).bat" or the "OceanFinder" Desktop shortcut.
# Shows a small setup window (no black console): gets a private Node.js, Claude Code and Git if missing,
# then hands over to launch.js, whose progress lines ("@@ <percent>|<title>|<detail>") drive the window.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

# The Setup .exe is a 32-bit program, so it (and its shortcuts) can start the 32-bit PowerShell on 64-bit Windows.
# Claude's official installer refuses a 32-bit process ("does not support 32-bit Windows"): start again in the 64-bit one.
if (-not [Environment]::Is64BitProcess) {
  $ps64 = Join-Path $env:WINDIR 'sysnative\WindowsPowerShell\v1.0\powershell.exe'
  if ([Environment]::Is64BitOperatingSystem -and (Test-Path $ps64)) {
    Start-Process $ps64 -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`"" -WindowStyle Hidden
    exit
  }
  [void][System.Windows.Forms.MessageBox]::Show('OceanFinder needs 64-bit Windows 10 or 11. This computer runs 32-bit Windows, which Claude does not support.', 'OceanFinder')
  exit 1
}

$NodeVersion = 'v22.14.0'
$Home2 = Join-Path $env:USERPROFILE '.oceanfinder'
$AppSrc = Split-Path -Parent $PSScriptRoot
$App = Join-Path $Home2 'app'
$NodeDir = Join-Path $Home2 "node-$NodeVersion"
New-Item -ItemType Directory -Force -Path $Home2 | Out-Null
$Log = Join-Path $Home2 'setup.log'
"`r`n==== $(Get-Date -Format s) START" | Add-Content $Log

# ------------------------------------------------------------------ the window
$bg = [System.Drawing.Color]::FromArgb(29, 26, 43)
$gold = [System.Drawing.Color]::FromArgb(250, 198, 101)
$soft = [System.Drawing.Color]::FromArgb(185, 180, 205)
$form = New-Object System.Windows.Forms.Form
$form.Text = 'OceanFinder'
$form.ClientSize = New-Object System.Drawing.Size(560, 330)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedSingle'
$form.MaximizeBox = $false
$form.BackColor = $bg
$form.Font = New-Object System.Drawing.Font('Segoe UI', 10)
$icon = Join-Path $AppSrc '.claude-plugin\icon.png'

if (Test-Path $icon) {
  $pic = New-Object System.Windows.Forms.PictureBox
  $pic.Image = [System.Drawing.Image]::FromFile($icon)
  $pic.SizeMode = 'Zoom'; $pic.Size = New-Object System.Drawing.Size(72, 72); $pic.Location = New-Object System.Drawing.Point(36, 34)
  $form.Controls.Add($pic)
  try { $form.Icon = [System.Drawing.Icon]::FromHandle(([System.Drawing.Bitmap]$pic.Image).GetHicon()) } catch {}
}
function New-Label($text, $size, $color, $x, $y, $w, $h, $bold) {
  $l = New-Object System.Windows.Forms.Label
  $l.Text = $text; $l.ForeColor = $color; $l.BackColor = $bg; $l.AutoSize = $false
  $l.Location = New-Object System.Drawing.Point($x, $y); $l.Size = New-Object System.Drawing.Size($w, $h)
  $style = if ($bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
  $l.Font = New-Object System.Drawing.Font('Segoe UI', $size, $style)
  $form.Controls.Add($l); return $l
}
$null = New-Label 'OceanFinder' 20 $gold 124 34 400 40 $true
$null = New-Label 'Your KDP niche research team is moving in' 10.5 $soft 126 74 400 24 $false
$title = New-Label 'Getting ready…' 13 ([System.Drawing.Color]::White) 36 140 488 30 $true
$detail = New-Label '' 10 $soft 36 172 488 22 $false
$bar = New-Object System.Windows.Forms.ProgressBar
$bar.Location = New-Object System.Drawing.Point(36, 206); $bar.Size = New-Object System.Drawing.Size(488, 14)
$bar.Minimum = 0; $bar.Maximum = 100; $bar.Value = 2
$form.Controls.Add($bar)
$pct = New-Label '' 9 $soft 36 226 488 20 $false
$hint = New-Label 'The first time takes a few minutes. Next time it opens in seconds.' 9 $soft 36 262 488 40 $false
$btn = New-Object System.Windows.Forms.Button
$btn.Text = 'Show details'; $btn.Visible = $false; $btn.FlatStyle = 'Flat'; $btn.ForeColor = $gold
$btn.Location = New-Object System.Drawing.Point(36, 284); $btn.Size = New-Object System.Drawing.Size(130, 32)
$btn.Add_Click({ Start-Process notepad.exe $Log })
$form.Controls.Add($btn)
$script:closed = $false
$form.Add_FormClosed({ $script:closed = $true })
$form.Show(); [System.Windows.Forms.Application]::DoEvents()

function Pump([int]$ms = 120) { $t = [DateTime]::Now.AddMilliseconds($ms); while ([DateTime]::Now -lt $t) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 30 } }
function Set-Step($p, $t, $d) {
  if ($t) { $title.Text = $t }
  $detail.Text = $d
  if ($p -is [int] -and $p -ge 0) { $bar.Value = [Math]::Min(100, [Math]::Max($bar.Value, $p)); $pct.Text = "$($bar.Value)%" }
  [System.Windows.Forms.Application]::DoEvents()
}
function Fail($t, $d) {
  "ERROR: $t - $d" | Add-Content $Log
  $title.Text = $t; $title.ForeColor = [System.Drawing.Color]::FromArgb(255, 138, 122)
  $detail.Text = $d; $hint.Text = 'Check your internet connection and double-click START again. If it keeps happening, send a screenshot of this window to support.'
  $btn.Visible = $true; $hint.Location = New-Object System.Drawing.Point(180, 280)
  while (-not $script:closed) { Pump 200 }
  exit 1
}
# run a program hidden and keep the window responsive while it works
function Run-Hidden($file, $argList) {
  $p = Start-Process -FilePath $file -ArgumentList $argList -WindowStyle Hidden -PassThru -RedirectStandardOutput "$Log.out" -RedirectStandardError "$Log.err"
  while (-not $p.HasExited) { Pump 150 }
  Get-Content "$Log.out", "$Log.err" -ErrorAction SilentlyContinue | Add-Content $Log
  return $p.ExitCode
}

try {
  # ---------------------------------------------------------------- 1) private Node.js (with a real progress bar)
  if (-not (Test-Path (Join-Path $NodeDir 'node.exe'))) {
    Set-Step 3 'Downloading the app engine' 'One time, about 30 MB'
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
    $url = "https://nodejs.org/dist/$NodeVersion/node-$NodeVersion-win-$arch.zip"
    $zip = Join-Path $Home2 'node.zip'
    $wc = New-Object System.Net.WebClient
    $task = $wc.DownloadFileTaskAsync($url, $zip)
    $total = 0
    try { $req = [System.Net.WebRequest]::Create($url); $req.Method = 'HEAD'; $res = $req.GetResponse(); $total = $res.ContentLength; $res.Close() } catch {}
    while (-not $task.IsCompleted) {
      if ((Test-Path $zip) -and $total -gt 0) {
        $got = (Get-Item $zip).Length
        Set-Step ([int](3 + 12 * $got / $total)) 'Downloading the app engine' ("{0:N0} of {1:N0} MB" -f ($got / 1MB), ($total / 1MB))
      }
      Pump 200
    }
    if ($task.IsFaulted) { throw $task.Exception.InnerException }
    Set-Step 15 'Unpacking the app engine' ''
    $job = Start-Job { param($z, $d) Expand-Archive $z -DestinationPath $d -Force } -ArgumentList $zip, $Home2
    while ($job.State -eq 'Running') { Pump 150 }
    Receive-Job $job -ErrorAction Stop | Out-Null
    Rename-Item (Join-Path $Home2 "node-$NodeVersion-win-$arch") $NodeDir
    Remove-Item $zip
  }
  $env:PATH = "$NodeDir;$env:USERPROFILE\.local\bin;$env:PATH"
  Set-Step 16 'App engine ready' ''

  # ---------------------------------------------------------------- 2) Claude Code (official installer) and Git
  if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
    Set-Step 18 'Installing Claude' 'Official Claude Code installer, one time'
    $code = Run-Hidden 'powershell.exe' '-NoProfile -ExecutionPolicy Bypass -Command "irm https://claude.ai/install.ps1 | iex"'
    $env:PATH = "$env:USERPROFILE\.local\bin;$env:PATH"
    if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { Fail 'Claude could not be installed' 'The official installer did not finish. Check your internet and try again.' }
  }
  Set-Step 25 'Claude is installed' ''
  if (-not (Get-Command git -ErrorAction SilentlyContinue) -and -not (Test-Path "$env:ProgramFiles\Git\bin\bash.exe")) {
    Set-Step 26 'Installing Git' 'Claude needs it. Windows may ask for permission — click Yes.'
    try { $null = Run-Hidden 'winget' 'install --id Git.Git -e --source winget --silent --accept-package-agreements --accept-source-agreements' } catch { "winget: $($_.Exception.Message)" | Add-Content $Log }
    # Claude Code on Windows cannot start (or sign in) without Git: say so now instead of failing later
    $gitBash = @("$env:ProgramFiles\Git\bin\bash.exe", "${env:ProgramFiles(x86)}\Git\bin\bash.exe", "$env:LOCALAPPDATA\Programs\Git\bin\bash.exe") | Where-Object { $_ -and (Test-Path $_) }
    if (-not $gitBash -and -not (Get-Command git -ErrorAction SilentlyContinue)) {
      Start-Process 'https://git-scm.com/download/win'
      Fail 'Git for Windows is needed' 'Claude needs it. The download page just opened: install it (Next, Next… Install), then start OceanFinder again.'
    }
  }

  # ---------------------------------------------------------------- 3) stop an old office, update the app files
  New-Item -ItemType Directory -Force -Path $App | Out-Null
  # started from the Desktop shortcut, the source IS the installed copy: nothing to copy (copying onto itself would delete it)
  $sameDir = (Resolve-Path $AppSrc).Path.TrimEnd('\') -ieq (Resolve-Path $App).Path.TrimEnd('\')
  $verOf = { param($d) try { (Get-Content (Join-Path $d '.claude-plugin\plugin.json') -Raw | ConvertFrom-Json).version } catch { '' } }
  # the same version is already installed: don't stop the office (that would end a running Director) or copy anything
  $update = -not $sameDir -and ((& $verOf $AppSrc) -ne (& $verOf $App))
  if ($update) {
    Set-Step 29 'Updating OceanFinder' ''
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -like '*.oceanfinder*office*dist*server*index.js*' } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  }
  if ($update) { Get-ChildItem -Force $AppSrc | ForEach-Object {
    $dest = Join-Path $App $_.Name
    if ($_.Name -in @('engine', 'office')) {
      robocopy $_.FullName $dest /E /XD node_modules /NFL /NDL /NJH /NJS /NP | Out-Null
    } else {
      if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
      Copy-Item $_.FullName $dest -Recurse -Force
    }
    [System.Windows.Forms.Application]::DoEvents()
  } }

  # "OceanFinder" with its icon on the Desktop and in the Start menu (opens the installed copy, no download folder needed)
  try {
    $wsh = New-Object -ComObject WScript.Shell
    $startMenu = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'
    foreach ($dir in @([Environment]::GetFolderPath('Desktop'), $startMenu)) {
      if (-not $dir -or -not (Test-Path $dir)) { continue }
      $lnk = $wsh.CreateShortcut((Join-Path $dir 'OceanFinder.lnk'))
      # conhost --headless runs PowerShell with no console window at all (also when Windows Terminal is the default terminal)
      $lnk.TargetPath = Join-Path $env:WINDIR 'System32\conhost.exe'
      $lnk.Arguments = '--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $App 'bin\start.ps1') + '"'
      $lnk.WorkingDirectory = $App
      $lnk.IconLocation = (Join-Path $App '.claude-plugin\icon.ico') + ',0'
      $lnk.Description = 'OceanFinder — your AI KDP research team'
      $lnk.WindowStyle = 7
      $lnk.Save()
    }
  } catch { "shortcut: $($_.Exception.Message)" | Add-Content $Log }

  # ---------------------------------------------------------------- 4) launch.js does the rest and reports progress
  $out = Join-Path $Home2 'launch.out'; $err = Join-Path $Home2 'launch.err'
  Remove-Item $out, $err -ErrorAction SilentlyContinue
  $p = Start-Process -FilePath (Join-Path $NodeDir 'node.exe') -ArgumentList ('"' + (Join-Path $App 'bin\launch.js') + '"') `
    -WindowStyle Hidden -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  $seen = 0; $state = ''
  while ($true) {
    $exited = $p.HasExited
    if (Test-Path $out) {
      $lines = @(Get-Content $out -ErrorAction SilentlyContinue)
      for ($i = $seen; $i -lt $lines.Count; $i++) {
        $line = $lines[$i]; $line | Add-Content $Log
        if ($line -match '^@@ ([^|]*)\|([^|]*)\|(.*)$') {
          $k = $Matches[1]; $t = $Matches[2]; $d = $Matches[3]
          if ($k -eq 'done') { $state = 'done'; Set-Step 100 $t $d }
          elseif ($k -eq 'error') { $state = 'error'; $errT = $t; $errD = $d }
          else { Set-Step ([int]$k) $t $d }
        }
      }
      $seen = $lines.Count
    }
    if ($exited) { break }
    Pump 150
  }
  Get-Content $err -ErrorAction SilentlyContinue | Add-Content $Log
  if ($state -eq 'error') { Fail $errT $errD }
  if ($state -ne 'done') { Fail 'Something went wrong' 'OceanFinder stopped unexpectedly.' }

  # ---------------------------------------------------------------- done: the office is open in the browser
  $title.ForeColor = [System.Drawing.Color]::FromArgb(95, 211, 141)
  $title.Text = '✓ Your office is open in the browser'
  $hint.Text = 'You can close this window. Next time, open OceanFinder from your Desktop or Start menu.'
  Pump 3500
  $form.Close()
} catch {
  Fail 'Something went wrong' $_.Exception.Message
}

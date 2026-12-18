# Adds TopBoard to the Start Menu (search "TopBoard", or right-click it there to pin to Start or the taskbar).
# Safe to run again: it just rewrites the shortcut. If TopBoard is already open, the shortcut brings it forward.
$exe = Join-Path $PSScriptRoot "..\src-tauri\target\release\topboard.exe" | Resolve-Path
$lnk = Join-Path ([Environment]::GetFolderPath("Programs")) "TopBoard.lnk"
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = "$exe"
$s.WorkingDirectory = Split-Path "$exe"
$s.IconLocation = "$exe,0"
$s.Description = "TopBoard cork board for the top monitor"
$s.Save()
Write-Host "Start Menu shortcut: $lnk"

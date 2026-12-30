# Takes the local runner of CF Side Editor away again. In PowerShell:
#
#   powershell -ExecutionPolicy Bypass -File "$HOME\cf-side-editor\uninstall.ps1"
#
# With -Stop it only ends the runner that is running now, which install.ps1 does before it starts a new one.
param([switch]$Stop)
$ErrorActionPreference = 'Stop'

$dataDir = Join-Path $env:USERPROFILE '.cf-side-editor'
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'

function Stop-Runner {
    $pidFile = Join-Path $dataDir 'keepalive.pid'
    if (-not (Test-Path -LiteralPath $pidFile)) { return }
    $id = 0
    $found = [int]::TryParse([IO.File]::ReadAllText($pidFile).Trim(), [ref]$id)
    # Without this file keepalive.js ends itself and the runner
    Remove-Item -LiteralPath $pidFile -Force
    if (-not $found) { return }
    for ($i = 0; $i -lt 30; $i++) {
        if (-not (Get-Process -Id $id -ErrorAction SilentlyContinue)) { return }
        Start-Sleep -Milliseconds 200
    }
    # The number may belong to another program by now
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $id"
    if ($process -and $process.CommandLine -like '*\native-host\keepalive.js*') { Stop-Process -Id $id -Force }
}

Stop-Runner
if ($Stop) { return }

Remove-ItemProperty -Path $runKey -Name 'CF Side Editor' -ErrorAction SilentlyContinue
$files = @(
    (Join-Path $dataDir 'keepalive.json'),
    (Join-Path $dataDir 'server-token'),
    (Join-Path $dataDir 'paired'),
    (Join-Path $dataDir 'daemon.log'),
    (Join-Path $dataDir 'daemon.err.log'),
    # The runner builds what is in here itself
    (Join-Path $dataDir 'bin'),
    (Join-Path $PSScriptRoot 'extension\local-token.json')
)
foreach ($file in $files) {
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Recurse -Force }
}

Write-Host 'Uninstalled CF Side Editor runner.'
Write-Host "Saved templates/solutions in $dataDir were left intact."
Write-Host ''
Write-Host "To remove the rest: click Remove on 'CF Side Editor' in chrome://extensions, then delete this folder:"
Write-Host "  $PSScriptRoot"

# Sets up the local runner of CF Side Editor on Windows, which compiles and tests your code. In PowerShell:
#
#   powershell -ExecutionPolicy Bypass -File "$HOME\cf-side-editor\install.ps1"
#
# It needs no administrator rights: the runner belongs to your own user account and starts when you sign in.
# Works in Windows PowerShell 5.1 and in PowerShell 7. Only plain ASCII here, as 5.1 reads anything else wrong.
param([string]$ExtensionId = '')
$ErrorActionPreference = 'Stop'

$minNode = 18
# The extension only talks to 27125. Another port is for the tests.
$port = if ($env:CFSE_PORT) { $env:CFSE_PORT } else { '27125' }
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$dataDir = Join-Path $env:USERPROFILE '.cf-side-editor'
$tokenFile = Join-Path $dataDir 'server-token'
$pairedFile = Join-Path $dataDir 'paired'
$extTokenFile = Join-Path $PSScriptRoot 'extension\local-token.json'
$manifestJson = Join-Path $PSScriptRoot 'extension\manifest.json'
$keepaliveJs = Join-Path $PSScriptRoot 'native-host\keepalive.js'

function Stop-Install([string[]]$Lines) {
    [Console]::Error.WriteLine('')
    foreach ($line in $Lines) { [Console]::Error.WriteLine($line) }
    exit 1
}

# Windows PowerShell writes a mark at the start of UTF-8 files that neither the browser nor Node expects there.
function Write-Text([string]$File, [string]$Text) {
    [IO.File]::WriteAllText($File, $Text, (New-Object Text.UTF8Encoding $false))
}

# Only you, and Windows itself, may read this. A disk without permissions, such as a USB stick, has nothing to set.
function Protect-File([string]$File) {
    $ErrorActionPreference = 'Continue'
    try {
        $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
        # Windows can give a new file rights of its own, for example to all administrators. The first line takes them away.
        icacls.exe $File /reset 2>&1 | Out-Null
        icacls.exe $File /inheritance:r /grant:r "*${me}:(F)" '*S-1-5-18:(F)' 2>&1 | Out-Null
    } catch { return }
}

# Starts a program without a window. Start-Process would hand it the output of this window in PowerShell 7, and
# whoever waits for the end of that output would wait for the runner.
function Start-Hidden([string]$File, [string]$Arguments) {
    $info = New-Object Diagnostics.ProcessStartInfo $File, $Arguments
    $info.UseShellExecute = $true
    $info.WindowStyle = 'Hidden'
    # Not this folder: Windows lets nobody move or delete a folder that a program works in
    $info.WorkingDirectory = $env:USERPROFILE
    $null = [Diagnostics.Process]::Start($info)
}

# PATH as it is now for new windows. This one may be older than the compiler or the Node you just installed.
function Get-FreshPath {
    $parts = @($env:PATH, [Environment]::GetEnvironmentVariable('Path', 'Machine'), [Environment]::GetEnvironmentVariable('Path', 'User'))
    ($parts | Where-Object { $_ }) -join [IO.Path]::PathSeparator
}

# The version and the real place of a node.exe, or nothing. Volta and others put a small starter in PATH, and fnm a
# folder that is gone after a restart, so Node itself says where it is. The place is encoded, because Windows
# PowerShell garbles letters such as an e with an accent, which many user folders have.
function Get-NodeInfo([string]$File) {
    $ErrorActionPreference = 'Continue'
    $script = "var p = process.execPath; if (/fnm_multishells/i.test(p)) p = require('fs').realpathSync(p); console.log(process.versions.node + ' ' + encodeURIComponent(p))"
    try { $answer = & $File -e $script 2>$null } catch { return }
    if ("$answer" -match '^(\d+)(\.\S+) (\S+)$') {
        [pscustomobject]@{ Major = [int]$Matches[1]; Version = 'v' + $Matches[1] + $Matches[2]; File = [Uri]::UnescapeDataString($Matches[3]) }
    }
}

function Find-Node([string]$SearchPath) {
    if ($env:CFSE_NODE) {
        $places = @($env:CFSE_NODE)
    } else {
        $places = @($SearchPath -split [regex]::Escape([IO.Path]::PathSeparator) | Where-Object { $_ } | ForEach-Object { $_.Trim('"').TrimEnd('\') + '\node.exe' })
        if ($env:ProgramFiles) { $places += "$env:ProgramFiles\nodejs\node.exe" }
        if ($env:NVM_SYMLINK) { $places += "$env:NVM_SYMLINK\node.exe" }
        if ($env:LOCALAPPDATA) { $places += "$env:LOCALAPPDATA\Volta\bin\node.exe" }
        if ($env:FNM_DIR) { $places += "$env:FNM_DIR\aliases\default\node.exe" }
        if ($env:APPDATA) { $places += "$env:APPDATA\fnm\aliases\default\node.exe" }
    }
    $old = $null
    foreach ($place in ($places | Select-Object -Unique)) {
        if (-not (Test-Path -LiteralPath $place -PathType Leaf -ErrorAction SilentlyContinue)) { continue }
        $info = Get-NodeInfo $place
        if ($info -and $info.Major -ge $minNode) { return $info }
        if ($info -and -not $old) { $old = $info }
    }
    $old
}

# The answer of the runner, or nothing. The first one takes a moment, as it looks for compilers.
function Get-Ping([string]$Token) {
    try {
        $request = [Net.WebRequest]::Create("http://127.0.0.1:$port/ping")
        $request.Proxy = $null
        $request.Timeout = 60000
        $request.Headers.Add('X-CFSE-Token', $Token)
        $response = $request.GetResponse()
        try {
            $reader = New-Object IO.StreamReader $response.GetResponseStream()
            $reader.ReadToEnd() | ConvertFrom-Json
        } finally { $response.Close() }
    } catch { return }
}

if ($env:OS -ne 'Windows_NT') { Stop-Install 'This script is for Windows. On Mac and Linux run: bash install.sh' }
if (-not (Test-Path -LiteralPath $manifestJson) -or -not (Test-Path -LiteralPath $keepaliveJs)) {
    Stop-Install "Some files are missing from $PSScriptRoot", 'Download CF Side Editor again and run install.ps1 from the whole folder.'
}

$freshPath = Get-FreshPath
$node = Find-Node $freshPath
if (-not $node) {
    Stop-Install 'Node.js is missing. The local runner needs it.',
        'Get it from https://nodejs.org (the LTS version), or run: winget install OpenJS.NodeJS.LTS',
        'Then run this again.'
}
if ($node.Major -lt $minNode) {
    Stop-Install "Node.js $($node.Version) is too old. The local runner needs version $minNode or newer.",
        'Get the LTS version from https://nodejs.org, or run: winget install OpenJS.NodeJS.LTS',
        'Then run this again.'
}

# The extension id follows from "key" in manifest.json, unless another one is given
if ($ExtensionId) {
    if ($ExtensionId -cnotmatch '^[a-p]{32}(,[a-p]{32})*$') { Stop-Install "'$ExtensionId' is not an extension id. Copy it from chrome://extensions." }
    $extId = $ExtensionId
} else {
    $key = ([IO.File]::ReadAllText($manifestJson) | ConvertFrom-Json).key
    $hash = [Security.Cryptography.SHA256]::Create().ComputeHash([Convert]::FromBase64String($key))
    $extId = -join ($hash[0..15] | ForEach-Object { [char](97 + ($_ -shr 4)); [char](97 + ($_ -band 15)) })
}

# The command in an extension from the Chrome Web Store brings its id and its key, as nobody can put a file into its folder
if ($env:CFSE_PAIR -and $env:CFSE_PAIR -cnotmatch '^[a-p]{32}:[0-9a-f]{32}$') {
    Stop-Install 'The command is not complete. Copy it from CF Side Editor again.'
}

$null = New-Item -ItemType Directory -Force -Path (Join-Path $dataDir 'solutions')

# Generate (or reuse) the secret that the extension and the runner share
$token = ''
if (Test-Path -LiteralPath $tokenFile) { $token = [IO.File]::ReadAllText($tokenFile) -replace '\s', '' }
if (-not $token) {
    $bytes = New-Object byte[] 32
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $token = -join ($bytes | ForEach-Object { $_.ToString('x2') })
}
Write-Text $tokenFile "$token`n"
Write-Text $extTokenFile "{`n  `"token`": `"$token`"`n}`n"
Protect-File $tokenFile
Protect-File $extTokenFile

# One line for each browser that was connected. Only the last ones stay: removing the extension leaves its line behind.
if ($env:CFSE_PAIR) {
    $pair = $env:CFSE_PAIR -replace ':', ' '
    $paired = @()
    if (Test-Path -LiteralPath $pairedFile) { $paired = @([IO.File]::ReadAllLines($pairedFile) | Where-Object { $_ -and $_ -cne $pair } | Select-Object -Last 9) }
    Write-Text $pairedFile ((($paired + $pair) -join "`n") + "`n")
    Protect-File $pairedFile
}

$settings = @{ env = @{ CFSE_PORT = $port; CFSE_TOKEN_FILE = $tokenFile; CFSE_EXT_ID = $extId } }
Write-Text (Join-Path $dataDir 'keepalive.json') ($settings | ConvertTo-Json)

try {
    $me = New-Object Security.Principal.WindowsPrincipal ([Security.Principal.WindowsIdentity]::GetCurrent())
    if ($me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
        Write-Host 'This window runs as administrator, and so will your tests until you sign in again. It is not needed: a normal window will do.'
        Write-Host ''
    }
} catch { $me = $null }

# What starts the runner when you sign in. conhost.exe --headless gives a program a console that is never shown, but it
# is not documented and old versions of Windows 10 lack it, so each way is tried here as Windows runs it later.
# The second one shows a window for a moment when you sign in.
$ways = @()
$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
if (Test-Path -LiteralPath $conhost) {
    $ways += @{ File = $conhost; Arguments = "--headless `"$($node.File)`" `"$keepaliveJs`"" }
}
$ways += @{ File = $node.File; Arguments = "`"$keepaliveJs`" --background" }

$oldPath = $env:PATH
$pong = $null
foreach ($way in $ways) {
    & (Join-Path $PSScriptRoot 'uninstall.ps1') -Stop
    try {
        # The compilers have to be found now too, not only after the next sign-in
        $env:PATH = $freshPath
        Start-Hidden $way.File $way.Arguments
    } catch {
        continue
    } finally {
        $env:PATH = $oldPath
    }
    $until = (Get-Date).AddSeconds(10)
    while (-not $pong -and (Get-Date) -lt $until) {
        Start-Sleep -Milliseconds 500
        $pong = Get-Ping $token
    }
    if ($pong) { break }
}

$command = "`"$($way.File)`" $($way.Arguments)"
if (-not (Test-Path -Path $runKey)) { $null = New-Item -Path $runKey -Force }
Set-ItemProperty -Path $runKey -Name 'CF Side Editor' -Value $command

if ($pong) {
    Write-Host "Runner daemon is running on http://127.0.0.1:$port"
    if (-not $pong.toolchains.cpp.available) {
        Write-Host ''
        Write-Host 'No C++ compiler found. That is fine, as C++ and C run inside the extension. To use your own, install one:'
        Write-Host '  winget install BrechtSanders.WinLibs.POSIX.UCRT      GCC, which also has <bits/stdc++.h>'
        Write-Host 'or get MSYS2 from https://www.msys2.org and run in it: pacman -S mingw-w64-ucrt-x86_64-gcc'
    }
    # Only a note, when Python or Java is missing
    try { & $node.File (Join-Path $PSScriptRoot 'native-host\missing.js') $port $tokenFile } catch { $null = $_ }
} else {
    $log = Join-Path $dataDir 'daemon.err.log'
    [Console]::Error.WriteLine("WARNING: Daemon did not respond yet. Check $log")
    if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log -Tail 3 | ForEach-Object { [Console]::Error.WriteLine("  $_") } }
}
if ($command.Length -gt 260) {
    Write-Host ''
    Write-Host 'The name of this folder is too long for Windows to start the runner when you sign in.'
    Write-Host 'Move the folder to a shorter place and run install.ps1 again from there.'
}

Write-Host ''
Write-Host 'Done!'
Write-Host "Extension ID : $extId"
Write-Host "Started by   : CF Side Editor, under Startup apps in Task Manager"
Write-Host "Token synced : $extTokenFile"
if (-not $env:CFSE_NO_STEPS -and $env:CFSE_PAIR) {
    Write-Host ''
    Write-Host 'Your browser is connected. Refresh your problem tab and click Run.'
} elseif (-not $env:CFSE_NO_STEPS) {
    Write-Host ''
    Write-Host 'Next steps:'
    Write-Host "  1. Open chrome://extensions and click the Reload button on 'CF Side Editor'"
    Write-Host "     (first time: turn on Developer mode, click Load unpacked and pick $PSScriptRoot\extension)"
    Write-Host '  2. Refresh your problem tab and click Run'
}

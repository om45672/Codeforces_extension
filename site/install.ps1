# Installs or updates CF Side Editor on Windows. In PowerShell:
#
#   irm https://om45672.github.io/Codeforces_extension/install.ps1 | iex
#
# It downloads the latest release to the folder cf-side-editor in your user folder and sets up the local runner, which
# compiles and tests your code. No administrator rights. To take it away again:
#
#   powershell -ExecutionPolicy Bypass -File "$HOME\cf-side-editor\uninstall.ps1"
#
# The same command in an extension from the Chrome Web Store has CFSE_PAIR in it, the id and the key of that extension, so
# that the runner lets it in.
#
# Settings, mostly for tests: CFSE_ZIP_URL (another zip), CFSE_DIR (another folder), CFSE_OPEN=0 (open nothing).

# Everything is in functions that the last line starts, so a download that is cut off runs nothing. And nothing here
# calls exit, which would close your window. Works in Windows PowerShell 5.1 and in PowerShell 7.

# True for a folder that this script or the zip made.
function Test-CfseFolder([string]$Folder) {
    foreach ($file in 'install.sh', 'native-host\server.js', 'extension\dist\content.js', 'extension\manifest.json') {
        if (-not (Test-Path -LiteralPath (Join-Path $Folder $file) -PathType Leaf)) { return $false }
    }
    Select-String -LiteralPath (Join-Path $Folder 'extension\manifest.json') -SimpleMatch '"name": "CF Side Editor"' -Quiet
}

# Runs a script of the zip in a PowerShell of its own, and gives its exit code.
function Invoke-CfseScript([string]$File, [string[]]$Arguments, [switch]$Quiet) {
    $ErrorActionPreference = 'Continue'
    $shell = Join-Path $PSHOME $(if ($PSVersionTable.PSEdition -eq 'Core') { 'pwsh' } else { 'powershell' })
    $before = $env:CFSE_NO_STEPS
    $env:CFSE_NO_STEPS = '1'
    try {
        if ($Quiet) { & $shell -NoProfile -ExecutionPolicy Bypass -File $File @Arguments 2>&1 | Out-Null }
        else { & $shell -NoProfile -ExecutionPolicy Bypass -File $File @Arguments | Out-Host }
    } finally { $env:CFSE_NO_STEPS = $before }
    $LASTEXITCODE
}

# Virus scanners open new files for a moment, and Windows moves no folder with an open file in it.
function Move-CfseFolder([string]$From, [string]$To) {
    for ($try = 1; ; $try++) {
        try { [IO.Directory]::Move($From, $To); return } catch { if ($try -ge 10) { throw } }
        Start-Sleep -Milliseconds 500
    }
}

function Save-CfseZip([string]$Url, [string]$File) {
    # Windows PowerShell offers websites only old encryption unless told otherwise, and its progress bar makes a
    # download many times slower.
    $ProgressPreference = 'SilentlyContinue'
    $protocols = [Net.ServicePointManager]::SecurityProtocol
    try {
        [Net.ServicePointManager]::SecurityProtocol = $protocols -bor [Net.SecurityProtocolType]::Tls12
        for ($try = 1; ; $try++) {
            try { Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $File; return } catch { if ($try -ge 3) { throw } }
            Start-Sleep -Seconds 1
        }
    } finally { [Net.ServicePointManager]::SecurityProtocol = $protocols }
}

# Shows the folder to pick, and a browser. Chromium opens no chrome:// page for another program on Windows, so typing
# the address is left to you.
function Show-CfseFolder([string]$Folder) {
    try { Start-Process explorer.exe -ArgumentList "/select,`"$Folder`"" } catch { return }
    foreach ($browser in 'chrome.exe', 'brave.exe', 'msedge.exe') {
        $info = New-Object Diagnostics.ProcessStartInfo $browser
        $info.UseShellExecute = $true
        try { $null = [Diagnostics.Process]::Start($info); return } catch { continue }
    }
}

function Install-CfSideEditor {
    $ErrorActionPreference = 'Stop'
    $site = 'https://github.com/om45672/Codeforces_extension'
    $url = if ($env:CFSE_ZIP_URL) { $env:CFSE_ZIP_URL } else { "$site/releases/latest/download/cf-side-editor.zip" }
    $target = if ($env:CFSE_DIR) { $env:CFSE_DIR } else { Join-Path $env:USERPROFILE 'cf-side-editor' }
    $work = ''
    $stopped = $false
    $global:LASTEXITCODE = 1
    try {
        if ($env:OS -ne 'Windows_NT') {
            throw "This command is for Windows. On Mac and Linux run:`n  curl -fsSL https://om45672.github.io/Codeforces_extension/install.sh | bash"
        }
        if ($target -notmatch '^([A-Za-z]:[\\/]|\\\\|/).*[^\\/]$') { throw 'CFSE_DIR must be a full path such as D:\cf-side-editor.' }
        $target = [IO.Path]::GetFullPath($target)

        $updating = $false
        if (Test-Path -LiteralPath $target) {
            $item = Get-Item -LiteralPath $target -Force
            if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "$target already exists and is not a folder, so it was left alone.`nMove it away, then run this again."
            } elseif (Test-Path -LiteralPath (Join-Path $target '.git')) {
                throw "$target is a git checkout, so it was left alone.`nUpdate it with git pull, then run install.ps1 in it."
            } elseif (Test-CfseFolder $target) {
                $updating = $true
            } elseif (Get-ChildItem -LiteralPath $target -Force | Select-Object -First 1) {
                throw "$target already exists and holds something else, so it was left alone.`nMove it away, then run this again."
            }
        }

        # Beside the target, so that moving the new folder into place is a rename and cannot stop halfway.
        $work = Join-Path (Split-Path -Parent $target) ('.cf-side-editor.' + [IO.Path]::GetRandomFileName())
        $null = New-Item -ItemType Directory -Force -Path $work
        $zip = Join-Path $work 'download.zip'

        Write-Host 'Downloading CF Side Editor...'
        try { Save-CfseZip $url $zip } catch {
            throw "The download did not work. Check your connection and try again, or get the zip from:`n  $site/releases/latest`n($($_.Exception.Message))"
        }
        try {
            Add-Type -AssemblyName System.IO.Compression.FileSystem
            [IO.Compression.ZipFile]::ExtractToDirectory($zip, (Join-Path $work 'new'))
        } catch { throw 'The downloaded file is damaged. Nothing was changed. Please try again.' }
        $fresh = Join-Path $work 'new\cf-side-editor'
        if (-not (Test-CfseFolder $fresh) -or -not (Test-Path -LiteralPath (Join-Path $fresh 'install.ps1'))) {
            throw 'The downloaded file is not CF Side Editor. Nothing was changed.'
        }

        $old = Join-Path $work 'old'
        if (Test-Path -LiteralPath $target) {
            # The key the extension and the runner share, and anything you put in the folder yourself.
            $key = Join-Path $target 'extension\local-token.json'
            if (Test-Path -LiteralPath $key) { Copy-Item -LiteralPath $key -Destination (Join-Path $fresh 'extension\local-token.json') }
            $uninstall = Join-Path $target 'uninstall.ps1'
            if (Test-Path -LiteralPath $uninstall) {
                $stopped = $true
                $null = Invoke-CfseScript $uninstall '-Stop' -Quiet
            }
            try { Move-CfseFolder $target $old } catch {
                throw "Something still uses $target, so it was left as it was.`nClose the windows and terminals that are open in it, then run this again."
            }
        }
        Move-CfseFolder $fresh $target
        $stopped = $false
        if (Test-Path -LiteralPath $old) {
            foreach ($item in Get-ChildItem -LiteralPath $old -Force) {
                $to = Join-Path $target $item.Name
                if (-not (Test-Path -LiteralPath $to)) { Move-Item -LiteralPath $item.FullName -Destination $to }
            }
        }

        Write-Host 'Setting up the local runner...'
        $runner = (Invoke-CfseScript (Join-Path $target 'install.ps1')) -eq 0

        Write-Host ''
        if ($env:CFSE_PAIR) {
            if ($runner) { Write-Host 'Your browser is connected. Go back to it, refresh the problem page and click Run.' }
        } elseif ($updating) {
            Write-Host "CF Side Editor is up to date in $target"
            Write-Host ''
            Write-Host 'Last step: open chrome://extensions, press the reload button of CF Side Editor, then refresh your problem page.'
            Write-Host 'Not in the list, or loaded from another folder? Click Load unpacked and pick:'
            Write-Host "  $target\extension"
        } else {
            Write-Host "CF Side Editor is in $target"
            Write-Host ''
            Write-Host 'Last step, in your browser (Chrome lets nobody do this for you):'
            Write-Host '  1. Open chrome://extensions'
            Write-Host '  2. Turn on Developer mode, top right'
            Write-Host '  3. Click Load unpacked and pick this folder:'
            Write-Host "     $target\extension"
            Write-Host 'If you loaded CF Side Editor from another folder before, do this too: tests only run from this one.'
        }
        Write-Host ''
        if (-not $runner) {
            throw "The local runner is not set up yet, so tests cannot run. The reason is above.`nFix it and run this command again. Writing and submitting code works without it."
        }
        if ($env:CFSE_OPEN -ne '0' -and -not $updating -and -not $env:CFSE_PAIR) { Show-CfseFolder (Join-Path $target 'extension') }
        $global:LASTEXITCODE = 0
    } catch {
        [Console]::Error.WriteLine("`n" + $_.Exception.Message)
        $global:LASTEXITCODE = 1
    } finally {
        # Also after Ctrl+C: puts the old folder back if the new one did not make it, and clears the temporary files.
        if ($work -and (Test-Path -LiteralPath $work)) {
            $back = Join-Path $work 'old'
            if ((Test-Path -LiteralPath $back) -and -not (Test-Path -LiteralPath $target)) { Move-CfseFolder $back $target }
            Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
        }
        if ($stopped -and (Test-Path -LiteralPath (Join-Path $target 'install.ps1'))) {
            $result = $global:LASTEXITCODE
            $null = Invoke-CfseScript (Join-Path $target 'install.ps1') -Quiet
            $global:LASTEXITCODE = $result
        }
    }
}

Install-CfSideEditor

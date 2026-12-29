# Installs, uses, updates and removes CF Side Editor as people do, with nothing changed or pretended: for a user folder
# with an awkward name, through the command of the website, with the real registry, conhost.exe and compilers.
# Only for the throwaway Windows of GitHub Actions (tests.yml), as it uses the real port and your real startup entry.
# It needs release\cf-side-editor.zip from package.mjs.
$ErrorActionPreference = 'Stop'
if (-not $env:GITHUB_ACTIONS) { throw 'This would replace the CF Side Editor of this computer, so it only runs in GitHub Actions.' }

$root = Split-Path -Parent $PSScriptRoot
$runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
$shell = Join-Path $PSHOME $(if ($PSVersionTable.PSEdition -eq 'Core') { 'pwsh.exe' } else { 'powershell.exe' })
$user = Join-Path $env:RUNNER_TEMP "J$([char]0xF6)rg & O'Neil"
$target = Join-Path $user 'cf-side-editor'
$data = Join-Path $user '.cf-side-editor'
$web = 'http://127.0.0.1:28123'

function Assert-That([bool]$Ok, [string]$What) {
    if (-not $Ok) { throw "Failed: $What" }
    Write-Host "ok   $What"
}

function Wait-For([string]$What, [scriptblock]$Check) {
    for ($i = 0; $i -lt 60; $i++) {
        if (& $Check) { Write-Host "ok   $What"; return }
        Start-Sleep -Milliseconds 500
    }
    throw "Failed: $What"
}

function Get-Runner([string]$Script) {
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like "*\native-host\$Script*" }
}

function Get-Token { ([IO.File]::ReadAllText("$target\extension\local-token.json") | ConvertFrom-Json).token }

function Test-Ping {
    try { (Invoke-RestMethod -UseBasicParsing -TimeoutSec 60 -Uri 'http://127.0.0.1:27125/ping' -Headers @{ 'X-CFSE-Token' = (Get-Token) }).type -eq 'pong' } catch { $false }
}

function Invoke-Code([string]$Language, [string]$Code) {
    $body = @{ runId = 'ci'; language = $Language; code = $Code; timeLimitMs = 10000; tests = @(@{ id = 'a'; input = "20 22`n"; expected = "42`n" }) } | ConvertTo-Json -Depth 5
    $answer = Invoke-WebRequest -UseBasicParsing -Method Post -Uri 'http://127.0.0.1:27125/run' -Headers @{ 'X-CFSE-Token' = (Get-Token) } -ContentType 'application/json' -Body $body
    $text = if ($answer.Content -is [byte[]]) { [Text.Encoding]::UTF8.GetString($answer.Content) } else { $answer.Content }
    if ($text -notmatch '"overallVerdict":"AC"') { Write-Host $text }
    $text -match '"overallVerdict":"AC"'
}

$before = $env:USERPROFILE
$server = $null
try {
    $serve = "require('http').createServer((q, r) => { const f = { '/install.ps1': 'site/install.ps1', '/cf-side-editor.zip': 'release/cf-side-editor.zip' }[q.url]; f ? r.end(require('fs').readFileSync(f)) : r.writeHead(404).end(); }).listen(28123, '127.0.0.1')"
    $server = Start-Process node -ArgumentList '-e', "`"$serve`"" -WorkingDirectory $root -WindowStyle Hidden -PassThru
    $null = New-Item -ItemType Directory -Force -Path $user
    $env:USERPROFILE = $user
    $env:CFSE_ZIP_URL = "$web/cf-side-editor.zip"
    $env:CFSE_OPEN = '0'
    Wait-For 'the website answers' { try { (Invoke-RestMethod -UseBasicParsing "$web/install.ps1").Length -gt 0 } catch { $false } }

    # In this very window, which has to stay open
    Invoke-RestMethod -UseBasicParsing "$web/install.ps1" | Invoke-Expression
    Assert-That ($LASTEXITCODE -eq 0) 'the command of the website installs'
    Assert-That (Test-Ping) 'the runner answers'
    $token = Get-Token
    $start = (Get-ItemProperty -Path $runKey).'CF Side Editor'
    Write-Host "     $start"
    Assert-That ($start -like '*conhost.exe" --headless *keepalive.js"') 'it starts at sign-in through conhost.exe'
    $keeper = @(Get-Runner 'keepalive.js')
    $runner = @(Get-Runner 'server.js')
    Assert-That ($keeper.Count -eq 1 -and $runner.Count -eq 1) 'one runner, and one that looks after it'
    $usual = (Get-Process -Id $PID).PriorityClass
    foreach ($process in (Get-Process -Id $keeper[0].ProcessId, $runner[0].ProcessId)) {
        Assert-That ($process.MainWindowHandle.ToInt64() -eq 0) "$($process.Id) has no window"
        Assert-That ($process.PriorityClass -eq $usual) "$($process.Id) is as fast as this window: $($process.PriorityClass), $usual"
    }
    Assert-That (Invoke-Code 'cpp' "#include <bits/stdc++.h>`nint main() { int a, b; std::cin >> a >> b; std::cout << a + b << '\n'; }") 'C++ runs'
    Assert-That (Invoke-Code 'python' 'print(sum(map(int, input().split())))') 'Python runs'

    Stop-Process -Id $runner[0].ProcessId -Force
    Wait-For 'a runner that crashed is started again' { $now = @(Get-Runner 'server.js'); $now.Count -eq 1 -and $now[0].ProcessId -ne $runner[0].ProcessId -and (Test-Ping) }

    # Windows runs the entry as it is when somebody signs in, with nothing of this window: no console, no variables. So
    # it looks into the real user folder, which gets the settings for a moment.
    & $shell -NoProfile -ExecutionPolicy Bypass -File "$target\uninstall.ps1" -Stop
    Assert-That (-not (Test-Ping)) 'the runner is stopped'
    Assert-That (-not (Get-Runner 'keepalive.js') -and -not (Get-Runner 'server.js')) 'and nothing of it is left'
    $null = New-Item -ItemType Directory -Force -Path "$before\.cf-side-editor"
    Copy-Item -LiteralPath "$data\keepalive.json" -Destination "$before\.cf-side-editor"
    $made = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $start; CurrentDirectory = $env:SystemRoot }
    Assert-That ($made.ReturnValue -eq 0) 'the entry for sign-in starts'
    Wait-For 'the runner answers after signing in' { Test-Ping }
    Assert-That (Invoke-Code 'cpp' "#include <iostream>`nint main() { int a, b; std::cin >> a >> b; std::cout << a + b; }") 'C++ runs then too'
    $env:USERPROFILE = $before
    & $shell -NoProfile -ExecutionPolicy Bypass -File "$target\uninstall.ps1" -Stop
    $env:USERPROFILE = $user
    Assert-That (-not (Get-Runner 'keepalive.js')) 'and stops again'

    # As on a new Windows, which runs no script files
    [IO.File]::WriteAllText("$target\my notes [1].txt", 'mine')
    & $shell -NoProfile -ExecutionPolicy Restricted -Command "irm $web/install.ps1 | iex; exit `$LASTEXITCODE"
    Assert-That ($LASTEXITCODE -eq 0) 'the same command updates, also where scripts are not allowed'
    Assert-That (Test-Ping) 'the runner answers again'
    Assert-That ((Get-Token) -eq $token) 'the key is the same'
    Assert-That ([IO.File]::ReadAllText("$target\my notes [1].txt") -eq 'mine') 'your own files are kept'
    Assert-That (-not (Get-ChildItem -LiteralPath $user -Force | Where-Object { $_.Name -like '.cf-side-editor.?*' })) 'no temporary folders are left'

    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File "$target\uninstall.ps1"
    Assert-That (-not (Test-Ping)) 'the runner is gone'
    Assert-That (-not (Get-Runner 'keepalive.js') -and -not (Get-Runner 'server.js')) 'and its processes'
    Assert-That (-not (Get-ItemProperty -Path $runKey).'CF Side Editor') 'and its entry for sign-in'
    Assert-That (-not (Test-Path -LiteralPath "$data\server-token") -and -not (Test-Path -LiteralPath "$target\extension\local-token.json")) 'and the key'
    Remove-Item -LiteralPath $target -Recurse -Force
    Assert-That (-not (Test-Path -LiteralPath $target)) 'the folder can be deleted'
} catch {
    foreach ($log in 'daemon.log', 'daemon.err.log', 'keepalive.json') {
        if (Test-Path -LiteralPath "$data\$log") { Write-Host "--- $log"; Get-Content -LiteralPath "$data\$log" -Tail 30 }
    }
    Get-CimInstance Win32_Process -Filter "Name = 'node.exe' OR Name = 'conhost.exe'" | ForEach-Object { Write-Host "$($_.ProcessId) $($_.CommandLine)" }
    throw
} finally {
    $env:USERPROFILE = $before
    if ($server) { Stop-Process -Id $server.Id -Force }
}

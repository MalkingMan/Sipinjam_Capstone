$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$cloud = Get-Command cloudflared -ErrorAction SilentlyContinue
$cloudPath = if ($cloud) { $cloud.Source } else { 'C:\Program Files (x86)\cloudflared\cloudflared.exe' }
if (!(Test-Path -LiteralPath $cloudPath)) { throw 'Pasang cloudflared dahulu: winget install --id Cloudflare.cloudflared --exact' }
foreach ($port in @(3000, 3001)) {
    if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
        throw "Port $port sedang dipakai. Hentikan SIPINJAM yang lama sebelum menjalankan skrip ini."
    }
}
$runDir = Join-Path $env:TEMP ('sipinjam-tunnel-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $runDir | Out-Null
$children = @()
try {
    $tunnel = Start-Process -FilePath $cloudPath -ArgumentList @('tunnel', '--url', 'http://127.0.0.1:3000') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$runDir\tunnel.out.log" -RedirectStandardError "$runDir\tunnel.err.log"
    $children += $tunnel
    $url = $null
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 1
        $log = Get-Content -LiteralPath "$runDir\tunnel.err.log" -Raw -ErrorAction SilentlyContinue
        if ($log -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $url = $Matches[0]; break }
        if ($tunnel.HasExited) { throw "Tunnel berhenti. Periksa $runDir" }
    }
    if (!$url) { throw "Link tunnel belum tersedia. Periksa $runDir" }
    # Only these child processes inherit the temporary public origin.
    $env:ALLOWED_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000,$url"
    $env:COOKIE_SECURE = 'true'
    $env:PORT = '3001'
    $env:__VITE_ADDITIONAL_SERVER_ALLOWED_HOSTS = ([uri]$url).Host
    $env:VITE_API_BASE = ''
    $node = (Get-Command node).Source
    $children += Start-Process -FilePath $node -ArgumentList 'server.js' -WorkingDirectory "$PSScriptRoot\backend" -WindowStyle Hidden -PassThru -RedirectStandardOutput "$runDir\backend.out.log" -RedirectStandardError "$runDir\backend.err.log"
    $children += Start-Process -FilePath $node -ArgumentList @('node_modules/vite/bin/vite.js', '--port', '3000', '--host', '127.0.0.1') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput "$runDir\frontend.out.log" -RedirectStandardError "$runDir\frontend.err.log"
    Start-Sleep -Seconds 3
    foreach ($child in $children) { if ($child.HasExited) { throw "Salah satu server berhenti. Periksa $runDir" } }
    Write-Host "SIPINJAM: $url"
    Write-Host 'Bagikan link HTTPS tersebut. Gunakan link ini juga untuk login dari laptop sendiri.'
    Write-Host "Log: $runDir"
    Write-Host 'Biarkan jendela ini terbuka. Tekan Ctrl+C untuk menghentikan semua proses simulasi.'
    while ($true) {
        Start-Sleep -Seconds 2
        foreach ($child in $children) { if ($child.HasExited) { throw "Salah satu server berhenti. Periksa $runDir" } }
    }
} finally {
    foreach ($child in $children) {
        if (!$child.HasExited) { Stop-Process -Id $child.Id -ErrorAction SilentlyContinue }
    }
}

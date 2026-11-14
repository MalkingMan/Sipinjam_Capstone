param(
    [string]$Url = 'http://localhost:3000',
    [string]$Goal = 'Buka halaman SIPINJAM dan periksa apakah formulir login terlihat. Jangan login, mendaftar, atau mengubah data.'
)
$ErrorActionPreference = 'Stop'
$agentDir = Join-Path $PSScriptRoot '.local-tools\jev-ultrafast'
if (!(Test-Path -LiteralPath "$agentDir\.venv\Scripts\python.exe")) {
    throw 'Instalasi Jev belum tersedia di .local-tools/jev-ultrafast.'
}
$envFile = Join-Path $agentDir '.env'
if (!(Test-Path -LiteralPath $envFile)) { throw "Isi konfigurasi API di $envFile terlebih dahulu." }
$config = Get-Content -LiteralPath $envFile -Raw
foreach ($key in @('TYPESAFE_API_KEY', 'TEXT_MODEL_API_KEY')) {
    if ($config -notmatch "(?m)^$key[ \t]*=[ \t]*[^\s`"']") {
        throw "Isi $key pada $envFile terlebih dahulu. Jangan kirim API key ke chat."
    }
}
Push-Location -LiteralPath $agentDir
try {
    & uv run --frozen --env-file .env python examples/run.py --url $Url --goal $Goal
    if ($LASTEXITCODE -ne 0) { throw 'Jev berhenti dengan error. Periksa pesan di atas.' }
} finally { Pop-Location }

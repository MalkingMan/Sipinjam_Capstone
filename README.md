Aplikasi web peminjaman barang.

SiPinjam menggunakan Node.js 24.23.0 LTS. Versi proyek tercatat di `.nvmrc`. Di Windows x64, `jalankan_sipinjam.bat` memakai Node.js proyek jika arsip resmi sudah diekstrak ke `.local-tools/node-v24.23.0-win-x64`. Jika folder tersebut belum tersedia, peluncur mencari Node.js dari instalasi Windows. [Unduh arsip Windows x64](https://nodejs.org/dist/v24.23.0/node-v24.23.0-win-x64.zip).

Untuk menjalankan perintah npm langsung dari PowerShell, aktifkan versi proyek lewat pengelola versi Node.js atau dahulukan instalasi lokal dalam sesi PowerShell.

```powershell
$nodeDir = Join-Path $PWD ".local-tools\node-v$(Get-Content .nvmrc)-win-x64"
$env:Path = "$nodeDir;$env:Path"
npm.cmd ci
npm.cmd ci --prefix backend
```

Backend memerlukan minimal Node.js 22.13.0 untuk memeriksa lampiran bukti pengambilan. Mulai ulang backend setelah mengganti versi Node.js.

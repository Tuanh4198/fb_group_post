# BĐS Poster (bản BĐS của Tiện ích FB, nhánh bds-nhadathd) - kéo code, đẩy code và tạo bản release (file zip để cài) lên GitHub chỉ bằng 1 lệnh.
# Bản BĐS dùng tag riêng bds-v<phiên bản> và file bds-poster-<phiên bản>.zip để không trùng với bản chính (tag v<phiên bản>).
# Cách dùng: bấm đúp release.bat, hoặc trong PowerShell:  .\release.ps1 "ghi chú thay đổi"
# Cần: git và GitHub CLI (gh) đã đăng nhập:  winget install GitHub.cli  rồi  gh auth login
param([string]$Message = "")

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location -LiteralPath $PSScriptRoot

function Step($t) { Write-Host "`n==> $t" -ForegroundColor Cyan }
function Fail($t) { Write-Host "`nLỖI: $t" -ForegroundColor Red; exit 1 }
function Run-Git { & git.exe @args; if ($LASTEXITCODE -ne 0) { Fail ("git " + ($args -join ' ') + " thất bại") } }

# 0. Kiểm tra công cụ
if (-not (Get-Command git.exe -ErrorAction SilentlyContinue)) { Fail "Chưa cài git (https://git-scm.com)." }
if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { Fail "Chưa cài GitHub CLI. Chạy: winget install GitHub.cli  rồi mở lại cửa sổ và chạy: gh auth login" }
& gh auth status *> $null
if ($LASTEXITCODE -ne 0) { Fail "GitHub CLI chưa đăng nhập. Chạy: gh auth login" }

$branch = (& git.exe rev-parse --abbrev-ref HEAD).Trim()
if ($branch -eq 'HEAD') { Fail "Đang ở trạng thái detached HEAD - hãy checkout nhánh bds-nhadathd trước." }
if ($branch -ne 'bds-nhadathd') { Write-Host "Cảnh báo: đang ở nhánh '$branch' (bản BĐS thường nằm ở nhánh bds-nhadathd). Sẽ đẩy đúng nhánh '$branch'." -ForegroundColor Yellow }
$tagPrefix = 'bds-v'
$zipBase = 'bds-poster'
$manifestPath = Join-Path $PSScriptRoot 'manifest.json'

function Get-Version { (Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json).version }
function Set-Version($v) {
  $raw = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8
  $raw = [regex]::Replace($raw, '"version"\s*:\s*"[^"]*"', '"version": "' + $v + '"', 1)
  [System.IO.File]::WriteAllText($manifestPath, $raw, (New-Object System.Text.UTF8Encoding($false)))
}

# 1. Lưu thay đổi đang có
Step "Lưu thay đổi trên máy (commit)"
Run-Git add -A
& git.exe diff --cached --quiet
if ($LASTEXITCODE -ne 0) {
  $msg = if ($Message) { $Message } else { "Cập nhật v" + (Get-Version) + " - " + (Get-Date -Format 'yyyy-MM-dd HH:mm') }
  Run-Git commit -m $msg
} else { Write-Host "Không có thay đổi mới." }

# 2. Kéo code mới nhất về
Step "Kéo code mới nhất (git pull --rebase)"
Run-Git pull --rebase --autostash origin $branch
Run-Git fetch --tags --force origin

# 3. Phiên bản: nếu tag đã tồn tại thì tự tăng số cuối (1.8.11.1 -> 1.8.11.2)
$ver = Get-Version
$tag = "$tagPrefix$ver"
& git.exe rev-parse -q --verify "refs/tags/$tag" *> $null
if ($LASTEXITCODE -eq 0) {
  $p = $ver.Split('.'); $p[$p.Length - 1] = [string]([int]$p[$p.Length - 1] + 1)
  $ver = $p -join '.'; $tag = "$tagPrefix$ver"
  Step "Bản $tag chưa có - tự tăng phiên bản trong manifest.json lên $ver"
  Set-Version $ver
  Run-Git add manifest.json
  Run-Git commit -m "Phiên bản $ver"
}

# 4. Đóng gói zip để cài (bỏ .git, tài liệu, script, thư mục dist)
Step "Đóng gói $zipBase-$ver.zip"
$dist = Join-Path $PSScriptRoot 'dist'
$stage = Join-Path ([System.IO.Path]::GetTempPath()) ("fbgp-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $dist, $stage | Out-Null
$exclude = @('.git', '.github', 'dist', 'tests', 'release.ps1', 'release.bat', '.gitignore', '.gitattributes')
Get-ChildItem -LiteralPath $PSScriptRoot -Force | Where-Object {
  $exclude -notcontains $_.Name -and $_.Name -notlike '*.md' -and $_.Name -notlike '*.zip' -and -not $_.Name.StartsWith('_')
} | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $stage -Recurse -Force }
$zip = Join-Path $dist "$zipBase-$ver.zip"
if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
Push-Location $stage
$items = @(Get-ChildItem -LiteralPath $stage -Force | ForEach-Object { $_.Name })
& tar.exe -a -c -f $zip @items
$tarOk = $LASTEXITCODE -eq 0
Pop-Location
Remove-Item -LiteralPath $stage -Recurse -Force
if (-not $tarOk -or -not (Test-Path -LiteralPath $zip)) { Fail "Không tạo được file zip." }
Write-Host ("Đã tạo: dist\$zipBase-$ver.zip ({0:N0} KB)" -f ((Get-Item $zip).Length / 1KB))

# 5. Đẩy code + tag
Step "Đẩy code lên GitHub"
Run-Git push origin $branch
Run-Git tag -a $tag -m "BĐS Poster $ver"
Run-Git push origin $tag

# 6. Tạo release kèm file zip (--latest=false: không giành nhãn "Latest" của bản chính)
Step "Tạo release $tag"
$notes = "Bản BĐS (nhadathd.com) của Tiện ích FB. Cài đặt: tải $zipBase-$ver.zip, giải nén, vào chrome://extensions, bật Chế độ nhà phát triển, bấm 'Tải tiện ích đã giải nén' và chọn thư mục vừa giải nén. Cập nhật: giải nén đè vào thư mục cũ rồi bấm nút tải lại trong chrome://extensions."
if ($Message) { $notes = "$Message`n`n$notes" }
& gh release create $tag $zip --title "BĐS Poster $ver" --target $branch --latest=false --notes $notes
if ($LASTEXITCODE -ne 0) { Fail "Tạo release thất bại (code và tag đã đẩy lên)." }

Step "Xong: $tag"
& gh release view $tag --json url --jq .url

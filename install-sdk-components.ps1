$sdkRoot = "C:\Users\User\AppData\Local\Android\Sdk"
$tmp = $env:TEMP

function DownloadAndExtract($url, $zipName, $destDir) {
    $zipPath = "$tmp\$zipName"
    Write-Host "Downloading $zipName..."
    & curl.exe -L --retry 3 -o $zipPath $url
    if ($LASTEXITCODE -ne 0) { Write-Error "Failed to download $zipName"; return $false }
    Write-Host "Extracting $zipName to $destDir..."
    New-Item -ItemType Directory -Force -Path $destDir | Out-Null
    Expand-Archive -Path $zipPath -DestinationPath $destDir -Force
    Remove-Item $zipPath -ErrorAction SilentlyContinue
    return $true
}

# platform-tools (adb, fastboot, etc.)
DownloadAndExtract `
    "https://dl.google.com/android/repository/platform-tools-latest-windows.zip" `
    "platform-tools.zip" `
    $sdkRoot

# build-tools 34.0.0
DownloadAndExtract `
    "https://dl.google.com/android/repository/build-tools_r34-windows.zip" `
    "build-tools-34.zip" `
    "$tmp\bt34-extract"

$btDest = "$sdkRoot\build-tools\34.0.0"
if (Test-Path "$tmp\bt34-extract\android-14") {
    New-Item -ItemType Directory -Force -Path $btDest | Out-Null
    Copy-Item -Path "$tmp\bt34-extract\android-14\*" -Destination $btDest -Recurse -Force
} elseif (Test-Path "$tmp\bt34-extract\build-tools") {
    New-Item -ItemType Directory -Force -Path $btDest | Out-Null
    Copy-Item -Path "$tmp\bt34-extract\build-tools\*" -Destination $btDest -Recurse -Force
} else {
    # copy whatever was extracted
    $extracted = Get-ChildItem "$tmp\bt34-extract" | Select-Object -First 1
    if ($extracted) {
        New-Item -ItemType Directory -Force -Path $btDest | Out-Null
        Copy-Item -Path "$($extracted.FullName)\*" -Destination $btDest -Recurse -Force
    }
}

# android-34 platform
DownloadAndExtract `
    "https://dl.google.com/android/repository/platform-34-ext8_r01.zip" `
    "platform-34.zip" `
    "$tmp\platform34-extract"

$platDest = "$sdkRoot\platforms\android-34"
$platExtracted = Get-ChildItem "$tmp\platform34-extract" | Select-Object -First 1
if ($platExtracted) {
    New-Item -ItemType Directory -Force -Path $platDest | Out-Null
    Copy-Item -Path "$($platExtracted.FullName)\*" -Destination $platDest -Recurse -Force
}

Write-Host ""
Write-Host "=== SDK structure ==="
Get-ChildItem $sdkRoot
Write-Host ""
Write-Host "Checking adb..."
& "$sdkRoot\platform-tools\adb.exe" version 2>&1

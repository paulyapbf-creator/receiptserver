$sdkRoot = "C:\Users\User\AppData\Local\Android\Sdk"
$zipPath = "$env:TEMP\cmdline-tools.zip"
$extractPath = "$env:TEMP\cmdline-extract"

Write-Host "Downloading Android command-line tools..."
& curl.exe -L --retry 3 --retry-delay 5 -o $zipPath "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip"
if ($LASTEXITCODE -ne 0) { Write-Error "Download failed"; exit 1 }
Write-Host "Download complete."

Write-Host "Extracting..."
Remove-Item -Recurse -Force $extractPath -ErrorAction SilentlyContinue
Expand-Archive -Path $zipPath -DestinationPath $extractPath -Force

$dest = "$sdkRoot\cmdline-tools\latest"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item -Path "$extractPath\cmdline-tools\*" -Destination $dest -Recurse -Force
Write-Host "Installed cmdline-tools to: $dest"

# Set ANDROID_HOME for this session
$env:ANDROID_HOME = $sdkRoot
$env:PATH = "$sdkRoot\cmdline-tools\latest\bin;$sdkRoot\platform-tools;$env:PATH"

Write-Host "Accepting licenses..."
$licenseInput = "y`ny`ny`ny`ny`ny`ny`n"
$licenseInput | & "$dest\bin\sdkmanager.bat" --licenses --sdk_root=$sdkRoot

Write-Host "Installing SDK components..."
& "$dest\bin\sdkmanager.bat" --sdk_root=$sdkRoot "platform-tools" "build-tools;34.0.0" "platforms;android-34"

Write-Host "SDK installation complete."
Write-Host "ANDROID_HOME = $sdkRoot"

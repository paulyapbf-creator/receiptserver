$jbrHome = "C:\Program Files\Android\Android Studio1\jbr"
$keytool = "$jbrHome\bin\keytool.exe"
$srcCacerts = "$jbrHome\lib\security\cacerts"
$customCacerts = "C:\Users\User\.gradle\custom-cacerts"
$certFile = "$env:TEMP\norton-webshield.cer"

# Copy original cacerts to user-writable location
Write-Host "Copying cacerts to user directory..."
Copy-Item $srcCacerts $customCacerts -Force

# Find Norton Web Shield root cert in Windows store
$nortonCert = Get-ChildItem Cert:\LocalMachine\Root | Where-Object { $_.Subject -like "*Norton*" }
if (-not $nortonCert) {
    $nortonCert = Get-ChildItem Cert:\CurrentUser\Root | Where-Object { $_.Subject -like "*Norton*" }
}

if ($nortonCert) {
    Write-Host "Importing Norton cert: $($nortonCert.Subject)"
    [System.IO.File]::WriteAllBytes($certFile, $nortonCert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert))
    & $keytool -importcert -trustcacerts -noprompt -alias "norton-webshield" -file $certFile -keystore $customCacerts -storepass changeit 2>&1
    Remove-Item $certFile -ErrorAction SilentlyContinue
    Write-Host "Done. Custom trust store at: $customCacerts"
} else {
    Write-Host "Norton cert not found!"
}

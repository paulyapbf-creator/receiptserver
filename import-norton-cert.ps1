$jbrHome = "C:\Program Files\Android\Android Studio1\jbr"
$keytool = "$jbrHome\bin\keytool.exe"
$cacerts = "$jbrHome\lib\security\cacerts"
$certFile = "$env:TEMP\norton-webshield.cer"

# Find Norton Web Shield root cert in Windows store
$nortonCert = Get-ChildItem Cert:\LocalMachine\Root | Where-Object { $_.Subject -like "*Norton*" -or $_.FriendlyName -like "*Norton*" }
if (-not $nortonCert) {
    $nortonCert = Get-ChildItem Cert:\CurrentUser\Root | Where-Object { $_.Subject -like "*Norton*" -or $_.FriendlyName -like "*Norton*" }
}

if ($nortonCert) {
    Write-Host "Found Norton cert: $($nortonCert.Subject)"
    [System.IO.File]::WriteAllBytes($certFile, $nortonCert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert))

    # Remove old entry if exists
    & $keytool -delete -alias "norton-webshield" -keystore $cacerts -storepass changeit 2>&1 | Out-Null

    # Import
    $result = & $keytool -importcert -trustcacerts -noprompt -alias "norton-webshield" -file $certFile -keystore $cacerts -storepass changeit 2>&1
    Write-Host "Import result: $result"
    Remove-Item $certFile -ErrorAction SilentlyContinue
} else {
    Write-Host "Norton cert not found in Windows Root store. Listing all roots with 'shield' or 'scan':"
    Get-ChildItem Cert:\LocalMachine\Root | Where-Object { $_.Subject -like "*shield*" -or $_.Subject -like "*scan*" -or $_.Subject -like "*security*" } | Select-Object Subject, Thumbprint | Format-Table
    Get-ChildItem Cert:\CurrentUser\Root | Where-Object { $_.Subject -like "*shield*" -or $_.Subject -like "*scan*" -or $_.Subject -like "*security*" } | Select-Object Subject, Thumbprint | Format-Table
}

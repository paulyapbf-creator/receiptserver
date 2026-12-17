$jbrHome = "C:\Program Files\Android\Android Studio1\jbr"
$keytool = "$jbrHome\bin\keytool.exe"
$cacerts = "$jbrHome\lib\security\cacerts"

# Sites to fetch certs from
$sites = @("plugins.gradle.org", "repo1.maven.org", "dl.google.com")

foreach ($site in $sites) {
    Write-Host "Getting cert chain from $site ..."
    $certCollection = [System.Security.Cryptography.X509Certificates.X509Certificate2Collection]::new()
    $tcpClient = [System.Net.Sockets.TcpClient]::new($site, 443)
    $sslStream = [System.Net.Security.SslStream]::new(
        $tcpClient.GetStream(), $false,
        { param($s,$c,$ch,$e)
            foreach ($el in $ch.ChainElements) { $certCollection.Add($el.Certificate) }
            return $true
        }
    )
    $sslStream.AuthenticateAsClient($site)
    $sslStream.Dispose(); $tcpClient.Dispose()

    $imported = 0
    foreach ($cert in $certCollection) {
        $alias = ($cert.Thumbprint).ToLower()
        $certFile = "$env:TEMP\cert-$alias.cer"
        [System.IO.File]::WriteAllBytes($certFile, $cert.Export([System.Security.Cryptography.X509Certificates.X509ContentType]::Cert))

        # Check if already in cacerts
        $existing = & $keytool -list -keystore $cacerts -storepass changeit -alias $alias 2>&1
        if ($existing -notmatch "does not exist" -and $existing -notmatch "Exception") {
            Write-Host "  Already trusted: $($cert.Subject)"
        } else {
            $result = & $keytool -importcert -trustcacerts -noprompt -alias $alias -file $certFile -keystore $cacerts -storepass changeit 2>&1
            if ($LASTEXITCODE -eq 0) {
                Write-Host "  Imported: $($cert.Subject)"
                $imported++
            } else {
                Write-Host "  Failed to import: $($cert.Subject) - $result"
            }
        }
        Remove-Item $certFile -ErrorAction SilentlyContinue
    }
    Write-Host "  $imported cert(s) imported for $site"
}
Write-Host "`nDone. Verifying JDK connectivity..."

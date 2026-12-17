# Lokaler SQL-Server-Testserver (Docker) für WinWorker-Backups.
#
# Legt einen Container mit Hostname "winworker-test" an (darauf prüfen die Skripte
# testserver-backups-einspielen.sql, anonymisieren-testkopie.sql und testserver-stand-*.sql),
# nur erreichbar über 127.0.0.1.
#   Backup-Ordner (Windows): <Root>\backup  ->  im Container: /backup (nur lesen)
#   Gesicherter Stand:       <Root>\stand   ->  im Container: /stand  (testserver-stand-sichern.sql)
#   SA-Passwort:             <Root>\sa-passwort.txt (wird beim ersten Start erzeugt, nie ins Repo)
#   Datenbanken:             Docker-Volume mh-winworker-data (bleibt bei Neustart und -Recreate erhalten)
#
# Image: Azure SQL Edge, weil SQL Server 2019/2022 im Container mindestens 2 GB RAM braucht und die
# Docker-VM hier auf 2 GB begrenzt ist (.wslconfig). Edge spielt Backups von SQL Server 2019 ein.
#
# Root bewusst außerhalb des Repos und außerhalb von OneDrive/Dropbox: dort liegen echte bzw.
# pseudonymisierte Daten.
#
# Aufruf:  pwsh packages/sync-winworker/sql/tools/testserver.ps1             (anlegen bzw. starten)
#          pwsh packages/sync-winworker/sql/tools/testserver.ps1 -Recreate   (Container neu, Volume bleibt;
#                                                                            z. B. für neue Ordner-Freigaben)
#          pwsh packages/sync-winworker/sql/tools/testserver.ps1 -Remove     (Container + Volume löschen;
#                                                                            backup\ und stand\ bleiben)

param(
  [string]$Root = (Join-Path $HOME "malerhub-winworker-test"),
  [int]$Port = 14340,
  [string]$Name = "mh-winworker-test",
  [string]$Volume = "mh-winworker-data",
  [string]$Hostname = "winworker-test",
  [switch]$Recreate,
  [switch]$Remove
)

$ErrorActionPreference = "Stop"

if ($Remove) {
  docker rm -f $Name 2>$null | Out-Null
  docker volume rm $Volume 2>$null | Out-Null
  Write-Host "Container $Name und Volume $Volume gelöscht. $Root\backup und $Root\stand bleiben (bei Bedarf selbst löschen)."
  return
}

$backup = Join-Path $Root "backup"
$stand = Join-Path $Root "stand"
New-Item -ItemType Directory -Force $backup, $stand | Out-Null

$pwFile = Join-Path $Root "sa-passwort.txt"
if (-not (Test-Path $pwFile)) {
  $pw = "Ww-" + [guid]::NewGuid().ToString("N").Substring(0, 20) + "!a1"
  Set-Content -Path $pwFile -Value $pw -NoNewline
}
$pw = (Get-Content $pwFile -Raw).Trim()

$since = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$exists = docker ps -a --filter "name=^$Name$" --format "{{.Names}}"
if ($exists -and $Recreate) {
  docker rm -f $Name | Out-Null
  $exists = $null
  Write-Host "Container $Name entfernt (Volume $Volume bleibt)."
}
if ($exists) {
  $running = docker ps --filter "name=^$Name$" --format "{{.Names}}"
  if ($running) {
    Write-Host "Container $Name läuft bereits."
    $since = $null
  } else {
    docker start $Name | Out-Null
    Write-Host "Container $Name gestartet."
  }
} else {
  docker run -d --name $Name --hostname $Hostname `
    -e ACCEPT_EULA=Y -e "MSSQL_SA_PASSWORD=$pw" `
    -p "127.0.0.1:${Port}:1433" `
    -v "${backup}:/backup:ro" -v "${stand}:/stand" -v "${Volume}:/var/opt/mssql" `
    mcr.microsoft.com/azure-sql-edge:latest | Out-Null
  Write-Host "Container $Name angelegt."
}

if ($since) {
  $ready = $false
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 2
    if ((docker logs --since $since $Name 2>&1 | Out-String) -match "SQL Server is now ready for client connections") {
      $ready = $true
      break
    }
  }
  if (-not $ready) { throw "SQL Server im Container $Name ist nach 2 Minuten nicht bereit (docker logs $Name)." }
}

$mounts = docker inspect $Name --format "{{range .Mounts}}{{.Destination}} {{end}}"
if ($mounts -notmatch "/stand") {
  Write-Warning "Container hat noch keinen Ordner /stand. Einmal mit -Recreate starten (Daten bleiben erhalten)."
}

Write-Host ""
Write-Host "Bereit:     127.0.0.1,$Port  (Benutzer sa, Passwort in $pwFile)"
Write-Host "Backups:    nach $backup kopieren (*.dat), im Container unter /backup"
Write-Host "Einspielen: packages/sync-winworker/sql/testserver-backups-einspielen.sql"
Write-Host "Danach:     packages/sync-winworker/sql/anonymisieren-testkopie.sql"
Write-Host "Stand:      testserver-stand-sichern.sql / testserver-stand-zuruecksetzen.sql ($stand)"

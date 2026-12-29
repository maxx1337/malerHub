# 0040 Ganze Platte verschlüsselt, Freigabe über eigenen Tang-Server

**Status:** angenommen (2026-12-29, Vorgabe des Providers), umgesetzt für den einfachen Server ([0039](0039-einfacher-server.md)) in `server/encrypt.sh`. In virtuellen Maschinen getestet, auf einem echten Server noch nicht. Ersetzt dort die Containerdatei aus [0037](0037-speicher-verschluesseln.md).

**Kontext:** Ein Hoster mit eigener Datenträger-Verschlüsselung ist zu teuer. 0037 verschlüsselt nur einen Bereich für Docker und App-Daten. Protokolle, Auslagerungsdatei und das System selbst müssen dort einzeln umgezogen oder abgeschaltet werden, und jede vergessene Stelle bleibt lesbar. Gewünscht ist die ganze Installation verschlüsselt.

**Entscheidung:**
- **Nachträglich an Ort und Stelle:** `malerhub encrypt` läuft auf dem frischen Server, so wie ihn der Hoster liefert. Beim Neustart hängt systemd die Platte aus und startet ein kleines System aus dem Arbeitsspeicher. Es verschlüsselt mit `cryptsetup reencrypt` die ganze Partition, auch den freien Platz.
- **Freigabe über Tang/Clevis** aus der Startumgebung heraus, auf einem anderen Server unter eigener Kontrolle. Die Pakete kommen von Ubuntu, ein eigener Dienst ist nicht nötig. Der Schlüssel verlässt den App-Server nie, der Tang-Server erfährt ihn nicht.
- **Notfall-Passwort** (24 zufällige Zeichen) für die Web-Konsole des Hosters. Der Befehl lässt es zur Kontrolle eingeben, bevor er etwas ändert.
- **Neustart nur mit Freigabe:** Den täglichen Neustart bei Bedarf macht `malerhub reboot-if-needed`. Es prüft jeden Abend den Tang-Server und meldet einen Ausfall über den Alarm des Backups, bis die Prüfung wieder gelingt.

**Verworfen:**
- *Neuinstallation über Rettungssystem oder eigenes ISO:* bei jedem Hoster anders und viele Handgriffe.
- *Gehosteter Tang-Dienst (Panocrypt):* Anbieter in den USA, kein AV-Vertrag gefunden, weitere Abhängigkeit.
- *SSH in der Startumgebung (dropbear):* zusätzlicher Zugang von außen, der gepflegt werden muss. Die Web-Konsole hat der Hoster ohnehin.
- *Vorhandene Daten mitverschlüsseln:* Ein Stromausfall dabei zerstört sie. Der Befehl lehnt Server mit Docker-Volumes ab.

**Folgen:**
- `/boot` bleibt unverschlüsselt. Wer die Platte im ausgeschalteten Zustand verändern kann, kann dort etwas unterschieben. Dagegen hülfe nur Secure Boot mit eigenen Schlüsseln.
- Ist der Tang-Server beim Start weg, wartet der Server, auch SSH geht dann nicht.
- Geschützt sind Platten, Snapshots und Kopien beim Hoster, nicht der Arbeitsspeicher und nicht der laufende Server. Führerscheinfotos werden deshalb zusätzlich in der App verschlüsselt (Issue #125).
- Der Tang-Server muss die Adresse des App-Servers kennen. Ändert sie sich, zuerst die Firewall dort anpassen und vor dem nächsten Neustart `malerhub encrypt` noch einmal ausführen: Eine feste Adresse steht auch in der Kernel-Zeile.
- Nur eine ext4-Systempartition. Bei weiteren Partitionen oder RAID bricht der Befehl ab, statt etwas unverschlüsselt zu lassen.

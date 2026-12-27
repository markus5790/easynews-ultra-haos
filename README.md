# Easynews Ultra für HAOS mit automatischen Updates

Dieses Repository enthält ein Home-Assistant-Add-on für amd64 und aarch64. Es überwacht den Branch `main` von [consti75/easynews-ultra](https://github.com/consti75/easynews-ultra).

## Einmalig einrichten

1. Ein neues GitHub-Repository erstellen und den **Inhalt dieses Ordners** in dessen Standard-Branch hochladen. Der Ordner `.github` muss dabei enthalten sein.
2. Unter **Actions → Update Easynews Ultra** bei Bedarf einen manuellen Lauf starten. Die geplante Prüfung erfolgt alle sechs Stunden.
3. In Home Assistant unter **Einstellungen → Add-ons/Apps → Store → Repositories** die URL deines neuen GitHub-Repositories hinzufügen.
4. Das Add-on aus diesem Repository installieren und in seiner Info-Seite **Auto-Update** aktivieren.
5. Unter Konfiguration `public_url` inklusive Port eintragen, etwa `http://192.168.5.209:7000`, speichern und starten. Falls nötig einen neuen Manifest-Link erstellen und in AIOStreams eintragen.

## Wechsel von der lokalen Installation

Vorher ein HAOS-Backup erstellen. Die Installation aus dem GitHub-Repository kann eine eigene Add-on-ID und einen eigenen Datenspeicher erhalten. Deshalb die lokale Installation zunächst stoppen und für die neue Installation den Port 7000 verwenden. Den neuen Manifest-Link bei Bedarf in AIOStreams ersetzen. Die alte Installation erst nach erfolgreichem Test entfernen.

## Ablauf

Die Automatik prüft den Original-Branch auf einen neuen Commit. Bei Änderungen übernimmt sie den Anwendungscode, wendet die AIOStreams-Anpassungen aus dem Fork von viniciusss100 sowie die HAOS-Anpassung für `public_url` an und prüft Syntax, Healthcheck, Konfigurationsseite und Manifest. Anschließend wird die HAOS-Version erhöht und ins eigene Repository übernommen. Home Assistant erkennt die neue Version im Add-on-Shop.

Bei Konflikten oder fehlgeschlagenen Tests stoppt der Workflow vor dem Veröffentlichen. Das Protokoll steht unter Actions. Die Patch-Datei enthält die AIOStreams-Anpassungen aus dem Fork 1.4.4. Bei Änderungen am Original müssen Konflikte gelegentlich von Hand aufgelöst werden.

Die Anfangsfassung basiert auf Fork 1.4.4 und behält die dortigen AIOStreams-Korrekturen. Der überwachte Originalstand beim Start steht in `upstream.json`. Updates folgen dem Original-Branch, einschließlich Änderungen ohne neuen Release-Tag. Die automatische Veröffentlichung erfolgt nach den genannten Tests. Diese ersetzen keinen echten Wiedergabetest.

## Herkunft

Anwendung von [consti75](https://github.com/consti75/easynews-ultra), AIOStreams-Anpassungen aus [viniciusss100](https://github.com/viniciusss100/easynews-ultra), MIT-Lizenz im Add-on-Ordner.

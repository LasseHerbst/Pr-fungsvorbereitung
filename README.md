# Prüfungsvorbereitung

Statische Web-App für die Lerngruppe. GitHub Pages veröffentlicht HTML, CSS und JavaScript. Supabase speichert Fragen, Antwortstatistik, Merkliste und erfolgreiche Anmeldungen.

## Supabase und Veröffentlichung

1. Im bestehenden Supabase-Projekt die Datenbank sichern und den Storage-Bucket `question-images` prüfen. Öffentliche Bild-URLs werden weiterhin für vorhandene Fragen verwendet. Beim Wechsel in ein anderes Projekt müssen auch Fragen, Profile, persönliche Daten und Bilder übernommen werden.
2. In einem Testprojekt mit vergleichbarem Schema und anschließend im Zielprojekt die [Migration](supabase/migrations/20261207090000_group_auth.sql) ausführen. Sie aktiviert RLS und sperrt den bisherigen PIN-Login über die Daten-API. Die bestehenden Profil-IDs, Fragen, Statistiken und Merkeinträge bleiben erhalten.
3. Je Person ein Supabase-Auth-Konto mit E-Mail und einem neuen individuellen Passwort einrichten. Die öffentliche Registrierung kann in Supabase deaktiviert werden. Jede Auth-Benutzer-ID dem jeweiligen **bestehenden** Profil zuordnen. Das Profil mit der ID 1 erhält den Anmeldeverlauf.

   ```sql
   update public.profiles
   set auth_user_id = '<UUID aus Authentication > Users>'::uuid
   where id = 1;
   ```

4. Die Projekt-URL und den zugehörigen Publishable-Key in `script.js` überprüfen. GitHub Pages benötigt ausschließlich den Publishable-Key.
5. Als Profil 1 und als reguläres Profil anmelden. Fragen und Bilder prüfen, eine Rechenaufgabe mit Toleranz anlegen, Quiz und Prüfung ausführen, anschließend den Anmeldeverlauf mit Filter und CSV prüfen.

Der Verlauf beginnt mit der neuen Anmeldung und wird serverseitig beim Erstellen einer Auth-Sitzung erfasst. Ältere Browser-Ereignisse und Einträge aus der optionalen Tabelle `login_events` werden nicht übernommen.

Frühere PINs aus der Git-Historie gelten als offengelegt. Die Migration entzieht Browsern den Zugriff auf `pin_code`. Nach der Umstellung kann die alte Spalte im Rahmen einer separaten Datenbankwartung entfernt werden.

## Entwicklung des Prüfungsportals

Der Branch `pruefungsportal-lernmodi` baut auf PR #6 auf. Für ein Testprojekt sind die beiden Migrationen in Zeitreihenfolge vorgesehen. Die zweite ergänzt vorhandene Fragen um optionale Metadaten und belässt vorhandene IDs, Lernstände und Merklisten. Bestandsfragen stehen unter „Nicht zugeordnet“. Der alte öffentliche Bildbucket bleibt für vorhandene Fragen eingerichtet. Originalanlagen gehören ausschließlich in den privaten Bucket `exam-originals`.

### Prüfungsvorgaben

Die IHK Pfalz nennt für AP2 schriftlich 105 Minuten Systementwurf, 105 Minuten Funktions- und Systemanalyse und 60 Minuten WiSo. Innerhalb der AP2 gelten 50/20/20/10 Prozent für Arbeitsauftrag/Systementwurf/Funktions- und Systemanalyse/WiSo. AP2 zählt 60 Prozent am Gesamtergebnis. Die Simulation zeigt Übungsergebnisse. Praktische Leistungen werden im Praxisbereich vorbereitet.

Grundlagen sind die [IHK Pfalz](https://www.ihk.de/pfalz/produktmarken/ausbildung/zwischen-und-abschlusspruefungen/pruefungen-a-z/elektroniker-fuer-automatisierungstechnik-1280444), [§ 14 IndElAusbV](https://www.gesetze-im-internet.de/indelausbv_2007/__14.html) und die [PAL-Berufsübersicht](https://www.ihk.de/stuttgart/pal/elektroniker-in-fuer-automatisierungstechnik-3100--5170586). Die Übersichten Herbst 2026 für AP1 und Winter 2026/27 für AP2 zeigen unterschiedliche Aufgabenblöcke, Abwahlen und Punktefaktoren. Regeln werden pro Termin und Bereich erst nach Abgleich der zugehörigen Unterlagen übernommen.

### Ersten PDF-Satz übernehmen

1. Aufgabenhefte, Anlagen und vorhandene Lösungsbögen zusammen bereitstellen. Dateien per SHA-256 erfassen. Scan/OCR und Originalseiten visuell abgleichen und Reihenfolge, Druckkennzeichen und Aufgabennummern nachvollziehen.
2. Strukturierte JSON-Daten privat erzeugen. Das Objekt enthält `set` und `questions`. Die Tests enthalten fünf synthetische Beispiele in `tests/fixture.mjs`.
3. Erst im Testprojekt die Leserechte prüfen. Anonym, mit angemeldetem Konto ohne Gruppenprofil und mit normalem Gruppenprofil testen. Anonyme und unzugeordnete Konten sollen keine Originalfragen oder Anlagen erhalten. Mitglieder sehen geprüfte Originalfragen und die zugehörigen Anlagen. Die Admin-Rolle sieht zusätzlich Entwürfe. Der Storage-API-Zugriff auf Anlagen läuft mit Anmeldung. Vor jedem Import überprüft das Portal, dass der Zielbucket privat ist.
4. Als Admin JSON und gegebenenfalls Anlagen zur Vorschau laden. Duplikate, Pflichtfelder, Seitenbezug und Antwortschlüssel kontrollieren. Fehlende Anlagen oder zweifelhafte Lösungen mit dem konkreten Grund als offen kennzeichnen. Erst nach Freigabe und passendem Zielprojekt speichern.
5. Die übernommenen Aufgaben gegen die Seiten und Punktvorgaben prüfen. Der vollständige Originalsatz wird nur angeboten, wenn die benötigten Bereiche vollständig und ihre Regeln bestätigt sind. Teilsätze lassen sich nach geprüften Einzelbereichen nutzen. AP2-Originalsimulationen bilden den schriftlichen Teil ab. Die praktische Leistung erfordert den Praxisbereich und den jeweiligen betrieblichen oder PAL-Auftrag.

Für einen Satz benötigt `set` eine eindeutige `key`, `title`, `part`, `year`, `term`, `files` mit `name`, `sha256`, `pages` sowie `sections`. `complete` wird erst nach Vollständigkeitsprüfung gesetzt. Eine Section besitzt `area`, `minutes`, `confirmed`, `reference`, `aids` und `blocks`. Jeder Block besitzt `key`, `expected`, `drop`, `points` nach Skalierung und bei Alternativen `variants`. Für AP2 gehören zu einem vollständigen schriftlichen Satz `design`, `analysis` und `wiso`.

Pro Aufgabe: `file`, `page`, `number` (Drucknummer einschließlich Teilaufgabe), `order` (Originalreihenfolge), `area`, `block`, ggf. `variant` und `droppable`, `topics`, `type`, `text`, `points`, ggf. `tags`, `group`, `context`, `groupImages` und `images`. Für Auswahlaufgaben dienen `options`, `correctIndex` (ab 0), `correctKey` und optional `optionKeys` mit den gedruckten Kennzeichen. Für Rechenaufgaben dienen `value`, `unit` und `tolerance`. Für offene Aufgaben steht die Musterlösung samt Bewertungshinweisen in `explanation`. Der Praxisbereich unterscheidet `practiceVariant: pal` und `practiceVariant: company`.

Lösungen erhalten `review: official` mit genauer Fundstelle oder `review: checked` mit dokumentierter Gegenprüfung. Beide benötigen `explanation` und `reviewReference`. Mit `review: pending` und `issue` bleibt die Aufgabe als Entwurf gesperrt. Eine geprüfte Nachlieferung mit `resolvePending: true` aktualisiert die Entwurfsfrage anhand ihrer ursprünglichen Kennung. Ältere WiSo-Aufgaben werden nach der Rechtslage des Termins geprüft, heutige Abweichungen stehen getrennt in der Begründung.

Anlagenpfade lauten `import/<PDF-SHA-256>/<Dateiname>.png` (auch JPEG oder WebP). Zum Upload werden die beiden Schrägstriche im Dateinamen durch `__` ersetzt. Der Import überspringt vorhandene Aufgaben anhand von Satz, Bereich, Projektvariante und Aufgabennummer. Die Datenbank prüft Originalkennungen und PDF-Hashes erneut, auch wenn zwei Imports parallel laufen. Dateien, die bereits hochgeladen wurden, kann ein wiederholter Import wiederverwenden. Der Aufgabensatz wird transaktional gespeichert.

Mehrere Lieferungen für denselben Termin verwenden dieselbe Satz-ID. Eine Lieferung kann nur ihren eigenen Prüfungsbereich und ihre eigenen PDFs enthalten. Bereits gespeicherte Bereiche und PDF-Referenzen bleiben erhalten. Bestätigte Regeln bleiben bei einem späteren Entwurf bestehen. Sobald alle Aufgaben vorliegen, lässt sich der Satz mit einer abschließenden Lieferung und `complete: true` vervollständigen. Die Oberfläche prüft weiterhin jeden Bereich auf fehlende Aufgaben und ungeprüfte Lösungen.


### Lokale Abnahme

`tests/browser.mjs` läuft in Chromium mit simulierten Supabase-Antworten auf einer lokal bereitgestellten Website. `tests/database.mjs` führt beide Migrationen gegen eine lokale PostgreSQL-Instanz via PGlite aus. `PLAYWRIGHT_MODULE`, `CHROME_BINARY`, `PORTAL_TEST_URL` und `PGLITE_MODULE` lassen sich bei Bedarf setzen. Standard-URL ist `http://127.0.0.1:18754/`. Die Testdaten sind vollständig künstlich.

Der Browser speichert pro Auth-Konto Aufgaben-IDs, Antworten, Markierungen und die absolute Frist lokal. Nach Neuladen und erneuter Anmeldung geht es mit derselben Frist weiter. Die Website blendet bis zur Abgabe den Lösungsbereich aus. Für diese Selbstlern-Simulation werden geprüfte Antworten vorab an angemeldete Gruppenmitglieder übertragen, da der Lernmodus direkte Rückmeldung gibt.

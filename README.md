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

(() => {
  'use strict';

  const section = document.getElementById('help-section');
  const helpButton = document.getElementById('btn-help');
  if (!section || !helpButton || section.dataset.helpReady === 'true') return;
  section.dataset.helpReady = 'true';

  // These are fictional examples. The guide never reads or writes exam or learner data.
  const demos = [
    {
      label: 'Orientierung',
      title: 'Finde den passenden Einstieg',
      steps: ['Start bündelt die wichtigsten Wege: Thema üben, Prüfung simulieren, Fehler wiederholen und Praxis &amp; Fachgespräch.', 'Für kurze Wiederholung nimm Lernen. Für einen Durchlauf auf Zeit nimm Simulation.'],
      scene: '<div class="ph-tiles"><span class="ph-key">▤ Thema üben</span><span>◷ Prüfung simulieren</span><span>↻ Fehler wiederholen</span><span>◇ Fachgespräch</span></div>',
      action: ['btn-home', 'Zu Start']
    },
    {
      label: 'Lernen',
      title: 'Stell dir eine Übungsrunde zusammen',
      steps: ['Wähle Prüfungsbereiche oder Themen. Du kannst mehrere anhaken. „Alles“ setzt deine Filter zurück.', 'Prüf die Zahl passender Fragen. Bei Bedarf setzt du ein Limit oder wählst „Ohne Rechenaufgaben“. Dann „Quiz starten“.', 'Du bekommst nach deiner Antwort direkt Rückmeldung. Wenn alle Antwortoptionen schon im Bild stehen, wählst du darunter die passende Nummer.'],
      scene: '<div class="ph-mock"><div class="ph-demo-row"><strong>Beispiel: Themen</strong></div><div class="ph-pills"><span class="ph-key">✓ Steuerungstechnik</span><span class="ph-key">✓ Antriebstechnik</span></div><div class="ph-demo-row"><span>12 passende Fragen</span><b>Quiz starten</b></div></div>',
      action: ['btn-quiz', 'Zu Lernen']
    },
    {
      label: 'Coach',
      title: 'Starte die personalisierte Lernrunde',
      steps: ['Auf Start zeigt die Karte „Heute üben“ deine nächste Runde. Über „Lernrunde starten“ bekommst du bis zu fünf Aufgaben: zuerst fällige Fehler, dann neue Fragen. Rechne mit etwa zwei Minuten pro Aufgabe.', '„Ohne Rechenaufgaben lernen“ ist eine Einstellung für diesen Browser. Sie ändert keine Simulationsaufgaben.'],
      scene: '<div class="ph-mock"><div class="ph-demo-row"><strong>Heute üben</strong><span>2 Fehler fällig · 1 neue Frage · ca. 6 Min.</span></div><div class="ph-pills"><span>☑ Ohne Rechenaufgaben lernen</span><span class="ph-key">Lernrunde starten</span></div></div>',
      action: ['btn-home', 'Zu Start']
    },
    {
      label: 'Fehler & Radar',
      title: 'Wiederhole Fehler und üb deine größten Lücken',
      steps: ['Nach einer falschen Lernantwort kannst du einen Grund markieren: „Geraten“, „Denkfehler“ oder „Thema nicht verstanden“. Die Aufgabe ist nach einem Tag wieder fällig. Löst du sie dann richtig, kommt sie nach drei weiteren Tagen erneut. Nach zwei richtigen Wiederholungen mit Abstand gilt sie als gelernt.', 'Der Prüfungsradar erscheint erst am Ende der ganzen Simulation. Er zeigt verlorene Punkte nach Themen und die Restzeit pro Prüfungsbereich. Sind passende Übungsaufgaben vorhanden, kannst du direkt deine bis zu zwei größten Lücken üben.', 'Du kannst freiwillig eine kurze Zusammenfassung kopieren. Das Portal verschickt nichts.'],
      scene: '<div class="ph-tiles ph-radar"><div><strong>Wo Punkte fehlen</strong><span>Messtechnik · 6 Punkte verloren</span><span>Sensorik · 3 Punkte verloren</span></div><div><strong>Wo die Zeit knapp war</strong><span>Systementwurf · 2:10 Min. übrig</span></div></div><div class="ph-pills"><span class="ph-key">Meine zwei größten Lücken üben</span></div>',
      action: ['btn-exam', 'Zu Simulation']
    },
    {
      label: 'Simulation starten',
      title: 'Bearbeite einen Prüfungsteil auf Zeit',
      steps: ['Öffne Simulation und wähle „Originalsatz“ oder „Gemischter Übungssatz“. Beim Originalsatz legst du Termin und Umfang fest.', 'Mit „Prüfung starten“ läuft die Zeit. Mit „Merken“ kennzeichnest du Aufgaben zum Wiederkommen. „Abwählen“ erscheint nur, wenn der Satz das erlaubt.', 'Lösungen bleiben bis zur Auswertung verborgen. Beim Neuladen läuft die Prüfungszeit weiter. Ist sie abgelaufen, wird der aktuelle Bereich ausgewertet.'],
      scene: '<div class="ph-mock"><div class="ph-demo-row"><strong>Aufgabe 4 von 20</strong><b>◷ 42:18</b></div><div class="ph-pills"><span>1 beantwortet</span><span>2 offen</span><span class="ph-key">4 ★ markiert</span></div><div class="ph-demo-row"><span>Aufgabenübersicht</span><strong>Weiter ›</strong></div></div>',
      action: ['btn-exam', 'Zu Simulation']
    },
    {
      label: 'Abgeben & Abbrechen',
      title: 'Beende die Simulation bewusst',
      steps: ['„Abgabe prüfen“ zeigt dir den Stand. Mit „Weiter bearbeiten“ kommst du zurück. Erst „Verbindlich abgeben“ wertet den Bereich aus.', '„Prüfung abbrechen“ beendet den Versuch erst nach „Abbrechen und zum Menü“. Offene Antworten gehen verloren; bereits abgegebene Prüfungsbereiche bleiben in der Statistik.', 'Bei mehreren Bereichen startest du nach der Abgabe den nächsten Prüfungsbereich. Die Gesamtauswertung mit Lösungsübersicht und Prüfungsradar erscheint erst nach dem letzten Bereich.'],
      scene: '<div class="ph-mock"><div class="ph-demo-row"><strong>Abgabe prüfen</strong><span>3 Aufgaben offen</span></div><div class="ph-tiles ph-decisions"><span>Weiter bearbeiten</span><span class="ph-key">Verbindlich abgeben</span></div><div class="ph-demo-row"><span>Abbrechen ist ein separater Vorgang.</span></div></div>',
      action: ['btn-exam', 'Zu Simulation']
    }
  ];
  let step = 0;
  section.innerHTML = `
    <div class="ph-intro">
      <p class="ph-kicker">Kurzanleitung</p>
      <h2 id="help-title" tabindex="-1">Hilfe zum Prüfungsportal</h2>
      <p>Wähle ein Kapitel oder geh die Anleitung Schritt für Schritt durch. Die Beispiele verändern deinen Lernstand nicht.</p>
    </div>
    <div class="ph-layout">
      <div class="ph-chapters">
        <h3 id="help-chapters-title">Kapitel</h3>
        <ol aria-labelledby="help-chapters-title">${demos.map((demo, index) => `<li><button type="button" class="ph-chapter" data-ph-step="${index}"><span class="ph-index" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span><span>${demo.label}</span></button></li>`).join('')}</ol>
      </div>
      <article class="ph-panel" aria-labelledby="help-step-title">
        <div class="ph-content"></div>
        <div class="ph-controls">
          <button type="button" data-ph-direction="-1">‹ Zurück</button>
          <button type="button" class="ph-action"></button>
          <button type="button" data-ph-direction="1">Weiter ›</button>
        </div>
      </article>
    </div>`;

  const content = section.querySelector('.ph-content');
  const action = section.querySelector('.ph-action');
  const chapters = [...section.querySelectorAll('.ph-chapter')];
  const previous = section.querySelector('[data-ph-direction="-1"]');
  const next = section.querySelector('[data-ph-direction="1"]');

  function render(index, focus = false) {
    step = Math.max(0, Math.min(demos.length - 1, index));
    const demo = demos[step];
    chapters.forEach((button, position) => {
      if (position === step) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    content.innerHTML = `
      <p class="ph-kicker">Kapitel ${step + 1} von ${demos.length}</p>
      <h3 id="help-step-title" tabindex="-1">${demo.title}</h3>
      <div class="ph-scene" aria-hidden="true"><span class="ph-scene-label">Beispielansicht</span>${demo.scene}</div>
      <ol class="ph-steps">${demo.steps.map(instruction => `<li>${instruction}</li>`).join('')}</ol>`;
    action.textContent = demo.action[1];
    previous.disabled = step === 0;
    next.disabled = step === demos.length - 1;
    if (focus) content.querySelector('h3').focus();
  }

  chapters.forEach(button => button.addEventListener('click', () => render(Number(button.dataset.phStep), true)));
  previous.addEventListener('click', () => render(step - 1, true));
  next.addEventListener('click', () => render(step + 1, true));
  action.addEventListener('click', () => {
    const target = document.getElementById(demos[step].action[0]);
    if (target) { target.click(); target.focus(); }
  });
  helpButton.addEventListener('click', () => {
    showSection('help');
    if (getComputedStyle(section).display !== 'none') section.querySelector('#help-title').focus();
  });
  render(0);
})();

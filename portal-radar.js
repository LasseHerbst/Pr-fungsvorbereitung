'use strict';

const radarNumber = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const radarStageLabel = current => examAreas[current.area]?.label || 'Gemischter Übungssatz';

function examRadarReport(attempt) {
  const groups = new Map();
  const timings = [];
  let pending = 0;
  let untagged = 0;
  let raw = false;
  for (const current of attempt.stages) {
    if (!current.submitted) continue;
    const excluded = new Set(current.dropped);
    const rows = current.ids.filter(id => !excluded.has(id)).map(questionById).filter(Boolean);
    const weights = new Map();
    const scale = !missingDrops(current);
    raw ||= !scale;
    for (const question of rows) {
      const key = question.metadata.block || '';
      weights.set(key, (weights.get(key) || 0) + (question.metadata.points || 1));
    }
    for (const question of rows) {
      const { id, metadata } = question;
      const max = metadata.points || 1;
      const answered = hasAnswer(current, id);
      if (question.questionType === 'open' && answered && current.self[id] == null) {
        pending++;
        continue;
      }
      const earned = !answered ? 0 : question.questionType === 'open'
        ? Math.max(0, Math.min(max, Number(current.self[id]) || 0))
        : autoGrade(question, current.answers[id]) ? max : 0;
      if (max <= earned) continue;
      const block = scale && current.blocks.find(item => item.key === (metadata.block || ''));
      const lost = (max - earned) * (block && weights.get(block.key) > 0 ? block.points / weights.get(block.key) : 1);
      const area = examAreas[metadata.area] ? metadata.area : '';
      const topic = metadata.topics?.find(value => typeof value === 'string' && value.trim())?.trim() || '';
      if (!topic && !area && !question.category) untagged++;
      const label = topic || examAreas[area]?.label || question.category || 'Nicht zugeordnet';
      const key = topic ? 'topic:' + topic : area ? 'area:' + area : 'other:' + label;
      const entry = groups.get(key) || { label, topic, area: topic ? '' : area, points: 0, wrong: 0, unanswered: 0, partial: 0, questionIds: [] };
      entry.points += lost;
      if (!answered) entry.unanswered++;
      else if (question.questionType === 'open') entry.partial++;
      else entry.wrong++;
      entry.questionIds.push(id);
      groups.set(key, entry);
    }
    const seconds = Number.isFinite(current.submittedAt) && Number.isFinite(current.deadline)
      ? Math.min(current.minutes * 60, Math.max(0, Math.floor((current.deadline - current.submittedAt) / 1000)))
      : current.reason === 'Zeit abgelaufen.' ? 0 : null;
    const threshold = Math.min(300, Math.ceil(current.minutes * 60 * .1));
    timings.push({ label: radarStageLabel(current), seconds, threshold });
  }
  return {
    groups: [...groups.values()].sort((a, b) => b.points - a.points || (b.wrong + b.partial) - (a.wrong + a.partial) || a.label.localeCompare(b.label, 'de')),
    timings, pending, untagged, raw
  };
}

function radarTimingText(seconds) {
  if (seconds === null) return 'Nicht erfasst (früherer Versuch)';
  if (seconds === 0) return 'Keine Restzeit';
  return Math.floor(seconds / 60) + ' Min. ' + String(seconds % 60).padStart(2, '0') + ' Sek. übrig';
}

function renderExamRadar() {
  const target = $('#exam-radar');
  if (!target) return;
  const detailsWasOpen = target.querySelector('details')?.open || false;
  target.replaceChildren();
  target.hidden = !examAttempt?.stages.every(current => current.submitted);
  if (target.hidden) return;
  const report = examRadarReport(examAttempt);
  const groups = report.groups.slice(0, 5);
  const trainable = report.groups
    .map(item => ({ ...item, questionIds: item.questionIds.filter(id => {
      const q = questionById(id);
      return q && q.questionType !== 'open' && allowedInPractice(q);
    }) }))
    .filter(item => item.questionIds.length)
    .slice(0, 2);
  target.innerHTML = `
    <div class="radar-title"><div><p class="portal-eyebrow">Deine Auswertung</p><h3 id="exam-radar-title">Prüfungsradar</h3></div><span class="radar-private">Nur in deinem Profil</span></div>
    <div class="radar-grid">
      <div class="radar-panel"><h4>Wo Punkte fehlen</h4>
        ${groups.length ? '<ol class="radar-losses">' + groups.map(group =>
          `<li><strong>${escapeHtml(group.label)}</strong><span>${radarNumber.format(group.points)} ${report.raw ? 'Punkte (teils Rohpunkte)' : 'Punkte'} verloren</span>
            <small>${[group.wrong ? group.wrong + ' falsch' : '', group.unanswered ? group.unanswered + ' offen' : '', group.partial ? group.partial + ' mit Punktabzug' : ''].filter(Boolean).join(' · ')}</small></li>`).join('') + '</ol>'
           : '<p>Bei den ausgewerteten Aufgaben fehlen keine Punkte.</p>'}
        ${report.pending ? `<p class="radar-note">${report.pending} Selbsteinschätzung(en) fehlen und zählen hier noch nicht als Fehler.</p>` : ''}
        ${report.untagged ? '<p class="radar-note">Nicht zugeordnete Aufgaben lassen sich über die Auswertung ansehen.</p>' : ''}
      </div>
      <div class="radar-panel"><h4>Wo die Zeit knapp war</h4><ul class="radar-timings">${report.timings.map(timing => `
        <li><strong>${escapeHtml(timing.label)}</strong><span>${escapeHtml(radarTimingText(timing.seconds))}${timing.seconds !== null && timing.seconds <= timing.threshold ? ' · knapp' : ''}</span></li>`).join('')}</ul>
        <p class="radar-note">„Knapp“ heißt: höchstens 10 % der Prüfungszeit übrig, maximal fünf Minuten.</p>
      </div>
    </div>
    <div class="radar-actions">
      ${trainable.length ? `<button id="exam-radar-train" type="button" class="radar-primary">${trainable.length === 2 ? 'Meine zwei größten Lücken üben' : 'Meine größte Lücke üben'}</button>` : ''}
      <p class="radar-note" id="exam-radar-status" role="status"></p>
    </div>
    <details class="radar-share"${detailsWasOpen ? ' open' : ''}>
      <summary>Fortschritt freiwillig teilen</summary>
      <p>Nur eine kurze Zusammenfassung. Keine Aufgaben, Antworten oder Namen. Die App verschickt nichts.</p>
      <label for="exam-radar-share-text">Text zum Kopieren</label>
      <textarea id="exam-radar-share-text" rows="3" readonly></textarea>
      <button id="exam-radar-copy" type="button" class="secondary-button">Zusammenfassung kopieren</button>
      <p id="exam-radar-share-status" class="radar-note" role="status"></p>
    </details>`;
  const cta = $('#exam-radar-train');
  if (cta) cta.onclick = () => {
    const started = typeof startCoachRound === 'function' && startCoachRound({
      topics: trainable.map(item => item.topic).filter(Boolean),
      areas: trainable.map(item => item.area).filter(Boolean),
      questionIds: trainable.flatMap(item => item.questionIds.slice(0, 2))
    });
    if (!started) $('#exam-radar-status').textContent = 'Dazu passen keine Fragen zu deinen Lerneinstellungen.';
  };
  const shared = $('#exam-radar-share-text');
  shared.value = 'Ich habe eine Prüfungssimulation abgeschlossen. '
    + (trainable.length ? 'Als Nächstes übe ich: ' + trainable.map(item => item.label).join(' und ') + '.' : 'Ich wiederhole jetzt die Auswertung.');
  $('#exam-radar-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(shared.value);
      $('#exam-radar-share-status').textContent = 'In die Zwischenablage kopiert.';
    } catch {
      shared.focus();
      shared.select();
      $('#exam-radar-share-status').textContent = 'Der Text ist markiert. Du kannst ihn manuell kopieren.';
    }
  };
}

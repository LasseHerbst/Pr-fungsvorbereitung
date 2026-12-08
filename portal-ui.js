'use strict';

let originalSets = [];
let examAttempt = null;
let examInterval = null;
let importPreview = null;
let practiceVariant = '';
let imageScale = 1;
const imageRequests = new Map();
const filterDimensions = {
  part: ['Prüfungsteil', question => [examAreas[question.metadata.area]?.part || 'unknown']],
  area: ['Prüfungsbereich', question => [question.metadata.area || 'unknown']],
  topics: ['Themen', question => question.metadata.topics?.length ? question.metadata.topics : ['unknown']],
  term: ['Jahr und Termin', question => [termKey(question.metadata) || 'unknown']],
  type: ['Aufgabentyp', question => [question.questionType]]
};

const filterLabel = (dimension, value) => value === 'unknown' ? 'Nicht zugeordnet'
  : dimension === 'area' ? examAreas[value]?.label || value
  : dimension === 'type' ? questionTypes[value] : value;

function refreshLearningFilters() {
  const panel = $('#learning-filters');
  const previous = new Set([...panel.querySelectorAll('input:checked')].map(input => input.dataset.dimension + ':' + input.value));
  panel.innerHTML = Object.entries(filterDimensions).map(([dimension, [label, values]]) => {
    const choices = uniqueValues(questions.filter(allowedInPractice).flatMap(values));
    if (dimension === 'part') choices.unshift(...['AP2', 'AP1'].filter(value => !choices.includes(value)));
    if (dimension === 'area') choices.unshift(...Object.keys(examAreas).filter(value => !choices.includes(value)));
    const markup = choices.map(value => {
      const checked = previous.has(dimension + ':' + value) ? ' checked' : '';
      return `<label><input type="checkbox" data-dimension="${dimension}" value="${escapeHtml(value)}"${checked}> ${escapeHtml(filterLabel(dimension, value))}</label>`;
    }).join('');
    return `<details class="filter-group"><summary>${label}</summary>${markup || '<p>Keine Werte vorhanden</p>'}</details>`;
  }).join('');
  updateQuizCount();
}

function learningQueue(count = Infinity) {
  const filters = Object.entries(filterDimensions).map(([dimension, [, getValues]]) => {
    const selected = [...document.querySelectorAll(`[data-dimension="${dimension}"]:checked`)].map(input => input.value);
    return question => !selected.length || getValues(question).some(value => selected.includes(value));
  });
  const eligible = questions.filter(allowedInPractice);
  const mode = quizModeFilter.value;
  const noCalculation = $('#quiz-no-calculation').checked;
  const matches = eligible.filter(question => filters.every(match => match(question))
    && (!quizCategoryFilter.value || quizCategoryFilter.value === question.category)
    && (!practiceVariant || question.metadata.practiceVariant === practiceVariant)
    && (!noCalculation || question.questionType !== 'calculation')
    && (mode !== 'weak' || getPerformance(question).wrong > 0)
    && (mode !== 'new' || getPerformance(question).answered === 0)
    && (mode !== 'favorites' || isFavorite(question.id)));
  return sampleQuestionGroups(eligible, matches, count, noCalculation);
}

function updateQuizCount() {
  const matches = learningQueue().length;
  $('#quiz-match-count').textContent = matches + (matches === 1 ? ' Frage' : ' Fragen') + ' verfügbar. Zusammengehörige Aufgaben können die gewählte Anzahl erhöhen.';
  startQuizBtn.disabled = matches === 0;
  $('#quiz-limit').max = matches || '';
  if (Number($('#quiz-limit').value) > matches) $('#quiz-limit').value = '';
  for (const details of document.querySelectorAll('.filter-group')) {
    const checked = details.querySelectorAll('input:checked').length;
    const summary = details.querySelector('summary');
    const label = summary.textContent.split(' · ')[0];
    summary.textContent = label + (checked ? ' · ' + checked : '');
  }
}

function clearLearningFilters() {
  document.querySelectorAll('#learning-filters input').forEach(input => { input.checked = false; });
  quizModeFilter.value = 'all';
  quizCategoryFilter.value = '';
  $('#quiz-limit').value = '';
  if (typeof applyCoachPreference === 'function') applyCoachPreference();
  else $('#quiz-no-calculation').checked = false;
  practiceVariant = '';
}

function renderHome() {
  if (typeof renderLernCoach === 'function') renderLernCoach();
  const failures = new Map();
  for (const question of questions.filter(allowedInPractice)) {
    const { wrong } = getPerformance(question);
    if (!wrong) continue;
    const labels = question.metadata.topics?.length ? question.metadata.topics : ['Nicht zugeordnet'];
    labels.forEach(label => failures.set(label, (failures.get(label) || 0) + wrong));
  }
  $('#home-errors').innerHTML = [...failures].sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([label, total]) => `<li>${escapeHtml(label)} · ${total} falsch</li>`).join('')
    || '<li>Für dein Profil sind noch keine Fehler gespeichert.</li>';
}

const practicePhases = {
  pal: [
    ['Planung', 'Auftrag lesen. Material, Werkzeuge, Ablauf und Prüfmittel aus den PAL-Unterlagen ableiten.'],
    ['Durchführung', 'Nach den vorgegebenen Unterlagen aufbauen, verdrahten und in Betrieb nehmen.'],
    ['Prüfen und Messen', 'Sichtkontrolle, Schutzmaßnahmen, Messwerte und Funktion nachvollziehbar prüfen.'],
    ['Dokumentation', 'Prüfprotokoll, Änderungen und Ergebnis festhalten.'],
    ['Begleitendes Fachgespräch', 'Bei der praktischen Aufgabe Entscheidungen und Prüfergebnisse erläutern.']
  ],
  company: [
    ['Planung', 'Betrieblichen Auftrag abgrenzen, Antrag und Ablauf mit dem Betrieb vorbereiten.'],
    ['Durchführung', 'Den genehmigten Auftrag im betrieblichen Ablauf bearbeiten und Entscheidungen festhalten.'],
    ['Prüfen und Messen', 'Sollvorgaben prüfen, Messwerte und Übergabe dokumentieren.'],
    ['Dokumentation', 'Die Durchführung mit den vom Betrieb und der IHK geforderten Unterlagen belegen.'],
    ['Auftragsbezogenes Fachgespräch', 'Das eigene Vorgehen, Alternativen und die Bewertung des Auftrags anhand der Dokumentation erläutern.']
  ]
};

function renderPractice() {
  const variant = $('#practice-variant').value;
  $('#practice-summary').textContent = variant === 'pal'
    ? 'Die PAL gibt die praktische Aufgabe und die Unterlagen zum jeweiligen Termin vor.'
    : 'Dein Ausbildungsbetrieb stellt einen eigenen Auftrag zur Genehmigung.';
  $('#practice-phases').innerHTML = practicePhases[variant].map(([title, detail]) =>
    `<details><summary>${title}</summary><p>${detail}</p></details>`).join('');
}

function enableImageZoom(images) {
  for (const img of images) {
    img.tabIndex = 0;
    img.setAttribute('role', 'button');
    img.setAttribute('aria-label', 'Anlage vergrößern');
    const open = () => {
      if (!img.getAttribute('src')) return;
      imageScale = 1;
      $('#image-full').style.maxWidth = '100%';
      $('#image-full').style.width = '';
      $('#image-full').src = img.src;
      $('#image-dialog').showModal();
    };
    img.onclick = open;
    img.onkeydown = event => {
      if (['Enter', ' '].includes(event.key)) {
        event.preventDefault();
        open();
      }
    };
  }
}

function renderQuestionMaterial(container, question) {
  const { context } = question.metadata;
  container.replaceChildren();
  if (context) {
    const paragraph = document.createElement('p');
    paragraph.className = 'exam-context';
    paragraph.textContent = context;
    container.append(paragraph);
  }
  for (const path of attachmentPaths(question.metadata)) {
    if (!privateImage(path)) continue;
    const img = document.createElement('img');
    img.alt = 'Anlage zur Aufgabe';
    container.append(img);
    enableImageZoom([img]);
    if (!imageRequests.has(path)) {
      const profile = currentProfile;
      const request = authHeaders().then(headers => fetch(SUPABASE_URL + '/storage/v1/object/authenticated/exam-originals/' + path,
        { headers, cache: 'no-store' })).then(response => {
        if (!response.ok || !/^image\/(png|jpeg|webp)$/.test(response.headers.get('content-type')?.split(';')[0] || '')) throw new Error('Anlage fehlt.');
        return response.blob();
      }).then(blob => {
        if (profile !== currentProfile) throw new Error('Anmeldung beendet.');
        return URL.createObjectURL(blob);
      });
      imageRequests.set(path, request);
      request.catch(() => { if (imageRequests.get(path) === request) imageRequests.delete(path); });
    }
    imageRequests.get(path).then(url => { img.src = url; }).catch(() => {
      if (!img.isConnected) return;
      const error = document.createElement('p');
      error.textContent = 'Anlage konnte nicht geladen werden.';
      img.replaceWith(error);
    });
  }
}

function appendSelfAssessment(container, question, onScore, saved = null) {
  const points = question.metadata.points || 1;
  const label = document.createElement('label');
  label.textContent = 'Selbsteinschätzung (0 bis ' + points + ' Punkte) ';
  const input = document.createElement('input');
  input.type = 'number';
  input.min = '0';
  input.max = points;
  input.step = 'any';
  input.value = saved ?? '';
  input.oninput = () => {
    if (input.validity.valid) onScore?.(input.value === '' ? null : Number(input.value));
  };
  label.append(input);
  container.append(label);
}

async function portalSignIn() {
  $('#btn-import').hidden = $('#import-section').hidden = !isAdmin();
  try {
    originalSets = (await allRows('exam_sets?select=definition&order=set_key')).map(row => row.definition);
  } catch (error) {
    if (error.status !== 404) $('#app-status').textContent = 'Originalsätze konnten nicht geladen werden.';
    originalSets = [];
  }
  if (typeof applyCoachPreference === 'function') applyCoachPreference();
  refreshLearningFilters();
}

function clearPortalSession() {
  for (const request of imageRequests.values()) request.then(URL.revokeObjectURL).catch(() => {});
  imageRequests.clear();
  if ($('#image-dialog').open) $('#image-dialog').close();
  $('#image-full').removeAttribute('src');
  $('#image-full').style.width = '';
  originalSets = [];
  disposeImportPreview();
  $('#mixed-status').textContent = '';
  $('#import-file').value = $('#import-images').value = '';
  $('#import-save').disabled = true;
  $('#import-results').replaceChildren();
  $('#import-status').textContent = '';
  $('#quiz-material').replaceChildren();
  quizFeedback.replaceChildren();
  quizFeedback.className = 'quiz-feedback';
  $('#exam-material').replaceChildren();
  $('#exam-review').replaceChildren();
  $('#btn-import').hidden = $('#import-section').hidden = true;
  clearLearningFilters();
  clearInterval(examInterval);
  examAttempt = null;
  showExamStart();
}

$('#learning-filters').onchange = updateQuizCount;
for (const id of ['quiz-category-filter', 'quiz-mode-filter']) $( '#' + id).onchange = updateQuizCount;
$('#quiz-no-calculation').onchange = event => {
  if (typeof saveCoachPreference === 'function' && !saveCoachPreference(event.target.checked)) {
    $('#app-status').textContent = 'Der Filter ist für diese Runde aktiv, konnte aber nicht gespeichert werden.';
  }
  updateQuizCount();
};
$('#quiz-clear').onclick = () => { clearLearningFilters(); updateQuizCount(); };
$('#btn-home').onclick = () => showSection('home');
$('#btn-practice').onclick = () => showSection('practice');
$('#btn-import').onclick = () => showSection('import');
$('#practice-variant').onchange = renderPractice;
for (const button of document.querySelectorAll('[data-portal-open]')) {
  button.onclick = () => {
    const section = button.dataset.portalOpen;
    if (section === 'errors' || section === 'quiz') {
      clearLearningFilters();
      quizModeFilter.value = section === 'errors' ? 'weak' : 'all';
      showQuizStart();
      showSection('quiz');
    } else showSection(section);
  };
}
for (const button of document.querySelectorAll('[data-practice]')) {
  button.onclick = () => {
    clearLearningFilters();
    const area = button.dataset.practice;
    const filter = $(`[data-dimension="area"][value="${area}"]`);
    if (filter) filter.checked = true;
    if (area === 'work') practiceVariant = $('#practice-variant').value;
    showQuizStart();
    showSection('quiz');
  };
}
renderPractice();
enableImageZoom([quizQuestionImage, examQuestionImage]);
for (const [id, delta] of [['image-larger', 0.5], ['image-smaller', -0.5]]) {
  $('#' + id).onclick = () => {
    imageScale = Math.min(4, Math.max(1, imageScale + delta));
    $('#image-full').style.maxWidth = (imageScale * 100) + '%';
    $('#image-full').style.width = imageScale === 1 ? '' : (imageScale * 100) + '%';
  };
}

$('#question-area').innerHTML = '<option value="">Bitte auswählen</option>' + Object.entries(examAreas)
  .map(([key, area]) => `<option value="${key}">${area.part} · ${area.label}</option>`).join('');
$('#question-topic').innerHTML = '<option value="">Bitte auswählen</option>' + examTopics
  .map(topic => `<option>${escapeHtml(topic)}</option>`).join('');
$('#question-area').onchange = () => { $('#question-practice-field').hidden = $('#question-area').value !== 'work'; };

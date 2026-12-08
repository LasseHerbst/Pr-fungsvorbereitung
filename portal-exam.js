'use strict';

const currentSet = () => originalSets.find(set => set.key === $('#original-set').value);
const writtenSections = set => set.sections.filter(section => section.area !== 'work');
const stage = () => examAttempt?.stages[examAttempt.active];
const questionById = id => questions.find(question => question.id === id);
const examKey = () => 'exam-portal-attempt-v1:' + session.user.id;
const hasAnswer = (current, id) => current.answers[id] !== undefined && String(current.answers[id]).trim() !== '';

function compiledSections(set) {
  const area = $('#original-area').value;
  return writtenSections(set).filter(section => !area || section.area === area);
}

function originalChoices(section) {
  return Object.fromEntries([...document.querySelectorAll('#original-variants select[data-variant]')]
    .filter(select => select.dataset.variant.startsWith(section.area + ':'))
    .map(select => [select.dataset.variant.split(':')[1], select.value]));
}

function renderOriginalCoverage(set) {
  const target = $('#original-coverage');
  const required = set.part === 'AP2' ? ['design', 'analysis', 'wiso'] : ['ap1'];
  const progress = new Map(writtenSections(set).map(section => [section.area, sectionCoverage(set, section, questions)]));

  target.innerHTML = required.map(area => {
    const coverage = progress.get(area);
    const name = examAreas[area].label;
    if (!coverage) return `<li><strong>${name}</strong> · Bereich noch nicht importiert</li>`;
    const details = [coverage.verified + '/' + coverage.expected + ' geprüft'];
    if (isAdmin()) {
      if (coverage.pending) details.push(coverage.pending + ' ungeprüft');
      if (coverage.missing) details.push(coverage.missing + ' noch nicht importiert');
    } else if (coverage.missing || coverage.pending) {
      details.push('Weitere Aufgaben ausstehend');
    }
    details.push(...coverage.issues);
    if (coverage.ready) details.push('Bereit');
    return `<li><strong>${name}</strong> · ${details.join(' · ')}</li>`;
  }).join('');
  return { required, progress };
}

function renderExamOptions(rebuildChoices = false) {
  const original = $('#exam-kind').value === 'original';
  $('#original-options').hidden = !original;
  $('#mixed-options').hidden = original;
  if (!original) {
    startExamBtn.disabled = false;
    return;
  }
  const sets = $('#original-set');
  const previousSet = sets.value;
  sets.innerHTML = originalSets.map(set => `<option value="${escapeHtml(set.key)}">${escapeHtml(set.title)} · ${set.year} ${escapeHtml(set.term)}</option>`).join('');
  if (originalSets.some(set => set.key === previousSet)) sets.value = previousSet;
  const set = currentSet();
  const status = $('#original-status');
  const scope = $('#original-area');
  const variantPanel = $('#original-variants');
  if (!set) {
    scope.replaceChildren();
    variantPanel.replaceChildren();
    $('#original-coverage').replaceChildren();
    status.textContent = 'Ein Originalsatz wird verfügbar, sobald die Aufgaben und die Regeln für den Termin geprüft sind.';
    startExamBtn.disabled = true;
    return;
  }

  const previousArea = scope.value;
  scope.innerHTML = `<option value="">${set.part === 'AP2' ? 'Vollständiger schriftlicher AP2-Satz' : 'Vollständiger schriftlicher AP1-Satz'}</option>`
    + writtenSections(set).map(section => `<option value="${section.area}">${examAreas[section.area].label}</option>`).join('');
  if (writtenSections(set).some(section => section.area === previousArea)) scope.value = previousArea;
  const sections = compiledSections(set);
  const scopeKey = set.key + ':' + scope.value;
  if (rebuildChoices || scopeKey !== variantPanel.dataset.scope) {
    variantPanel.dataset.scope = scopeKey;
    variantPanel.innerHTML = sections.map(section => section.blocks.filter(block => block.variants?.length)
      .map(block => `<label>${examAreas[section.area].label} · Projekt
        <select data-variant="${section.area}:${block.key}"><option value="">Bitte auswählen</option>
          ${block.variants.map(value => `<option value="${value}">${value}</option>`).join('')}
        </select></label>`).join('')).join('');
  }
  const { required } = renderOriginalCoverage(set);
  const gaps = sections.filter(section => !sectionCoverage(set, section, questions, originalChoices(section)).ready).map(section =>
    examAreas[section.area].label + ' ist noch nicht bereit.');
  if (!scope.value && (!set.complete || required.some(area => !sections.some(section => section.area === area)))) {
    gaps.unshift('Der vollständige schriftliche Satz ist noch unvollständig.');
  }
  const variantMissing = [...variantPanel.querySelectorAll('select')].some(select => !select.value);
  const aids = sections.map(section => examAreas[section.area].label + ' · ' + section.minutes + ' Min. · Hilfsmittel: '
    + (section.aids?.join(', ') || 'keine'));
  status.textContent = gaps.length ? gaps.join(' ') : [...aids, variantMissing ? 'Wähle die Projektvariante.' : ''].filter(Boolean).join(' | ');
  startExamBtn.disabled = gaps.length > 0 || variantMissing;
}

function makeStage(questionsInOrder, definition) {
  return {
    ...definition,
    ids: questionsInOrder.map(question => question.id),
    answers: {}, marked: [], dropped: [], self: {}, index: 0, deadline: null, submitted: false
  };
}

function persistExam() {
  try {
    localStorage.setItem(examKey(), JSON.stringify(examAttempt));
    return true;
  } catch {
    $('#app-status').textContent = 'Der Prüfungsstand kann hier nicht gespeichert werden. Lass den Tab geöffnet.';
    return false;
  }
}

function restoreExam() {
  try {
    const saved = JSON.parse(localStorage.getItem(examKey()) || 'null');
    if (!saved) return false;
    if (!saved.stages.every(current => current.ids.every(id => {
      const question = questionById(id);
      return question && allowedInPractice(question);
    }))) {
      $('#app-status').textContent = 'Eine Aufgabe des gespeicherten Prüfungsstands ist inzwischen nicht mehr verfügbar.';
      return false;
    }
    if (saved.active < 0 || !saved.stages[saved.active]) return false;
    examAttempt = saved;
    if (stage().submitted) renderExamResult();
    else openStage();
    return true;
  } catch {
    return false;
  }
}

function startExam() {
  renderExamOptions();
  if (startExamBtn.disabled || !currentProfile) return;
  const kind = $('#exam-kind').value;
  let stages;
  let title = 'Gemischter Übungssatz';
  if (kind === 'original') {
    const set = currentSet();
    title = set.title;
    stages = compiledSections(set).map(section => {
      return makeStage(sectionQuestions(set, section, questions, originalChoices(section)), section);
    });
  } else {
    if (!examDuration.reportValidity()) return;
    const matches = selectedQuestions(examCategoryFilter.value, examModeFilter.value);
    const chosen = sampleQuestionGroups(questions.filter(allowedInPractice), matches, Infinity, false);
    if (!chosen.length) {
      $('#mixed-status').textContent = 'Für diese Auswahl gibt es keine Fragen.';
      return;
    }
    stages = [makeStage(chosen, { minutes: Number(examDuration.value), blocks: [] })];
  }
  examAttempt = { kind, title, stages, active: 0 };
  openStage();
}

function closeExamDialogs() {
  for (const id of ['#exam-submit-panel', '#exam-abort-panel']) {
    const dialog = $(id);
    if (dialog.open) dialog.close();
  }
}

function clearExamAttempt() {
  try {
    localStorage.removeItem(examKey());
  } catch {
    // Navigation still works if browser storage is disabled.
  }
  clearInterval(examInterval);
  examInterval = null;
  examAttempt = null;
  showExamStart();
}

function showAbortExam() {
  if (!examAttempt || examAttempt.stages.every(current => current.submitted)) return;
  const submitted = examAttempt.stages.some(current => current.submitted);
  $('#exam-abort-status').textContent = submitted
    ? 'Dein laufender Prüfungsversuch wird beendet. Bereits abgegebene Prüfungsbereiche bleiben in deiner Statistik erhalten.'
    : 'Deine bisherigen Antworten in diesem Versuch werden verworfen. Es wird nichts abgegeben oder gewertet.';
  $('#exam-abort-panel').showModal();
}

function abortExam() {
  if (!examAttempt) return;
  clearExamAttempt();
  showSection('home');
  $('#btn-home').focus();
}

function showExamStart() {
  closeExamDialogs();
  document.body.classList.remove('exam-in-progress');
  examStart.style.display = 'block';
  examActive.style.display = 'none';
  examEnd.style.display = 'none';
}

function openStage() {
  document.body.classList.add('exam-in-progress');
  const current = stage();
  current.deadline ??= Date.now() + current.minutes * 60_000;
  persistExam();
  examStart.style.display = examEnd.style.display = 'none';
  examActive.style.display = 'block';
  closeExamDialogs();
  clearInterval(examInterval);
  if (!tickExam()) return;
  examInterval = setInterval(tickExam, 250);
  showExamQuestion();
}

function tickExam() {
  const current = stage();
  if (!current || current.submitted) return false;
  const seconds = Math.max(0, Math.ceil((current.deadline - Date.now()) / 1000));
  const formatted = formatTime(seconds);
  if (examTimer.textContent !== formatted) examTimer.textContent = formatted;
  if (!seconds) gradeStage('Zeit abgelaufen.');
  return Boolean(seconds);
}

function renderOverview() {
  const current = stage();
  $('#exam-overview').innerHTML = current.ids.map((id, index) => {
    const question = questionById(id);
    const label = question.metadata.number || index + 1;
    const status = current.dropped.includes(id) ? 'abgewählt' : hasAnswer(current, id) ? 'beantwortet' : 'offen';
    const marked = current.marked.includes(id);
    return `<button class="secondary-button" type="button" data-exam-index="${index}" aria-current="${index === current.index}"
      aria-label="Aufgabe ${escapeHtml(label)}, ${status}${marked ? ', markiert' : ''}">${escapeHtml(label)} ${marked ? '★ ' : ''}${status}</button>`;
  }).join('');
}

function setExamAnswer(id, answer) {
  if (!tickExam()) return;
  stage().answers[id] = answer;
  persistExam();
  renderOverview();
}

function showExamQuestion() {
  const current = stage();
  if (!tickExam()) return;
  const question = questionById(current.ids[current.index]);
  const { id, metadata } = question;
  const number = metadata.number || current.index + 1;
  examProgress.textContent = `${examAttempt.title} · Aufgabe ${number} · ${current.index + 1}/${current.ids.length}`;
  examCategoryBadge.textContent = examAreas[metadata.area]?.label || question.category || 'Nicht zugeordnet';
  examQuestionText.textContent = question.text;
  showQuestionImage(examQuestionImage, question.image);
  renderQuestionMaterial($('#exam-material'), question);
  $('#exam-prev').disabled = current.index === 0;
  $('#exam-next').disabled = current.index === current.ids.length - 1;
  $('#exam-mark').checked = current.marked.includes(id);
  const block = current.blocks.find(item => item.key === metadata.block);
  const dropped = current.dropped.includes(id);
  $('#exam-drop-label').hidden = !(metadata.droppable && block?.drop);
  $('#exam-drop').checked = dropped;
  $('#exam-drop').disabled = !dropped && current.dropped.filter(key => questionById(key).metadata.block === metadata.block).length >= (block?.drop || 0);
  examAnswers.replaceChildren();
  if (question.questionType === 'multiple_choice') {
    question.answers.forEach((answer, index) => {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'exam-answer';
      radio.disabled = dropped;
      radio.checked = current.answers[id] === index;
      radio.onchange = () => setExamAnswer(id, index);
      label.append(radio, ' ' + choiceDisplay(question, index));
      examAnswers.append(label);
    });
  } else {
    const label = document.createElement('label');
    label.textContent = question.questionType === 'calculation' && question.answerUnit ? 'Dein Ergebnis in ' + question.answerUnit : 'Deine Antwort';
    const input = document.createElement(question.questionType === 'open' ? 'textarea' : 'input');
    if (question.questionType === 'calculation') input.inputMode = 'decimal';
    input.value = current.answers[id] ?? '';
    input.disabled = dropped;
    input.oninput = () => setExamAnswer(id, input.value);
    label.append(input);
    examAnswers.append(label);
  }
  renderOverview();
}

function toggleCurrentId(list, checked) {
  const current = stage();
  const id = current.ids[current.index];
  if (!tickExam()) return;
  current[list] = checked ? uniqueValues([...current[list], id]) : current[list].filter(value => value !== id);
  persistExam();
  showExamQuestion();
}

function automaticDrops(current) {
  return current.blocks.flatMap(block => {
    const group = current.ids.filter(id => questionById(id).metadata.block === block.key);
    if (!block.drop || block.defaultDrop !== 'last' || group.some(id => current.dropped.includes(id))) return [];
    return group.filter(id => questionById(id).metadata.droppable).slice(-block.drop);
  });
}

function missingDrops(current, dropped = current.dropped) {
  return current.blocks.some(block => dropped.filter(id => questionById(id).metadata.block === block.key).length !== (Number(block.drop) || 0));
}

function showSubmission() {
  if (!tickExam()) return;
  const current = stage();
  const auto = automaticDrops(current);
  const dropped = [...current.dropped, ...auto];
  const unanswered = current.ids.filter(id => !dropped.includes(id) && !hasAnswer(current, id));
  const numbers = unanswered.map(id => questionById(id).metadata.number || current.ids.indexOf(id) + 1);
  const lines = [numbers.length ? numbers.length + ' gewertete Aufgaben sind noch offen.' : 'Alle gewerteten Aufgaben sind beantwortet.'];
  if (auto.length) lines.push('Abwahl laut Aufgabenheft: ' + auto.map(id => questionById(id).metadata.number).join(', ') + '.');
  if (missingDrops(current, dropped)) {
    const choices = current.blocks.filter(block => block.drop).map(block => {
      const count = dropped.filter(id => questionById(id).metadata.block === block.key).length;
      return count === block.drop ? '' : (block.title || block.label || block.key) + ' (' + count + ' von ' + block.drop + ')';
    });
    lines.push('Wähle vor der Abgabe die erforderlichen Aufgaben ab: ' + choices.filter(Boolean).join(', ') + '.');
  }
  $('#exam-confirm').disabled = missingDrops(current, dropped);
  $('#exam-submit-status').textContent = lines.join(' ');
  $('#exam-submit-unanswered').hidden = numbers.length === 0;
  $('#exam-submit-unanswered').open = false;
  $('#exam-submit-unanswered-list').textContent = numbers.join(', ');
  $('#exam-submit-panel').showModal();
}

function autoGrade(question, answer) {
  if (question.questionType === 'open') return null;
  return question.questionType === 'calculation'
    ? isCorrectAnswer(question, { type: 'calculation', value: parseDecimal(String(answer ?? '')) ?? NaN })
    : answer === question.correctIndex;
}

function gradeStage(reason = '') {
  const current = stage();
  if (!current || current.submitted) return;
  clearInterval(examInterval);
  examInterval = null;
  closeExamDialogs();
  current.dropped.push(...automaticDrops(current));
  current.submitted = true;
  current.submittedAt = Date.now();
  current.reason = reason;
  persistExam();
  for (const id of current.ids) {
    const question = questionById(id);
    if (!current.dropped.includes(id) && hasAnswer(current, id) && question.questionType !== 'open') {
      trackAnswer(question, autoGrade(question, current.answers[id]));
    }
  }
  renderExamResult();
}

function stageScore(current) {
  const counted = current.ids.map(questionById).filter(question => !current.dropped.includes(question.id));
  const totals = new Map();
  let unscored = 0;
  for (const question of counted) {
    const { id, metadata } = question;
    const key = metadata.block || '';
    const total = totals.get(key) || { earned: 0, possible: 0 };
    const points = metadata.points || 1;
    const auto = autoGrade(question, current.answers[id]);
    if (auto === null && hasAnswer(current, id) && current.self[id] == null) unscored++;
    total.earned += auto === null ? (current.self[id] || 0) : auto ? points : 0;
    total.possible += points;
    totals.set(key, total);
  }
  const useScaled = !missingDrops(current);
  let earned = 0;
  let possible = 0;
  for (const [key, total] of totals) {
    const block = useScaled && current.blocks.find(item => item.key === key);
    possible += block ? block.points : total.possible;
    earned += block ? total.earned / total.possible * block.points : total.earned;
  }
  return { earned, possible, unscored, raw: !useScaled };
}

function renderExamTotals() {
  const number = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
  $('#exam-category-result').innerHTML = examAttempt.stages.filter(current => current.submitted).map(current => {
    const result = stageScore(current);
    const label = examAreas[current.area]?.label || 'Gemischter Übungssatz';
    const pending = result.unscored ? ' · ' + result.unscored + ' Selbstbewertungen offen' : '';
    const errorCounts = new Map();
    for (const id of current.ids.filter(id => !current.dropped.includes(id))) {
      const question = questionById(id);
      if (!hasAnswer(current, id) || autoGrade(question, current.answers[id]) !== false) continue;
      const area = examAreas[question.metadata.area]?.label || 'Nicht zugeordnet';
      errorCounts.set(area, (errorCounts.get(area) || 0) + 1);
    }
    const errors = [...errorCounts].map(([area, count]) => `<li>${area}: ${count} falsch</li>`).join('');
    return `<p>${label}: ${number.format(result.earned)}/${number.format(result.possible)} ${result.raw ? 'Rohpunkte (Abwahl unvollständig)' : 'Punkte'}${pending}</p>${errors ? '<ul>' + errors + '</ul>' : ''}`;
  }).join('');
}

function renderExamResult() {
  const current = stage();
  examStart.style.display = examActive.style.display = 'none';
  examEnd.style.display = 'block';
  examResult.textContent = [current.reason, examAttempt.title, examAreas[current.area]?.label].filter(Boolean).join(' · ');
  const review = $('#exam-review');
  review.replaceChildren();
  const complete = examAttempt.stages.every(item => item.submitted);
  $('#exam-result-title').textContent = complete ? 'Prüfung abgeschlossen' : 'Prüfungsbereich abgegeben';
  renderExamRadar();
  document.body.classList.toggle('exam-in-progress', !complete);
  $('#exam-next-section').hidden = complete;
  $('#restart-exam').hidden = !complete;
  $('#abort-exam-between').hidden = complete;
  if (!complete) {
    $('#exam-category-result').replaceChildren();
    examResult.textContent += ' · Auswertung nach dem letzten Prüfungsbereich.';
    return;
  }
  for (const finished of examAttempt.stages) appendStageReview(review, finished);
  renderExamTotals();
  renderStatistics();
}

function appendStageReview(review, current) {
  const grouped = new Map();
  for (const id of current.ids) {
    const question = questionById(id);
    const label = examAreas[question.metadata.area]?.label || 'Nicht zugeordnet';
    if (!grouped.has(label)) grouped.set(label, []);
    grouped.get(label).push(question);
  }
  for (const [label, rows] of grouped) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = label;
    details.append(summary);
    details.open = true;
    for (const question of rows) {
      const { id, metadata } = question;
      const article = document.createElement('article');
      article.className = 'question-card';
      const answer = current.answers[id];
      const given = question.questionType === 'multiple_choice' ? question.answers[answer] : answer;
      const outcome = current.dropped.includes(id) ? 'Abgewählt'
        : !hasAnswer(current, id) ? 'Offen'
        : question.questionType === 'open' ? 'Selbsteinschätzung' : autoGrade(question, answer) ? 'Richtig' : 'Falsch';
      article.innerHTML = `<h3>${escapeHtml(metadata.number || '')} ${escapeHtml(question.text)}</h3><p>${outcome} · Deine Antwort: ${escapeHtml(given ?? '—')}</p>
        <div class="solution-box">${escapeHtml(solutionText(question))}</div>`;
      const material = document.createElement('div');
      renderQuestionMaterial(material, question);
      article.insertBefore(material, article.querySelector('.solution-box'));
      if (outcome === 'Selbsteinschätzung') appendSelfAssessment(article, question, score => {
        current.self[id] = score;
        persistExam();
        renderExamTotals();
        renderExamRadar();
      }, current.self[id]);
      details.append(article);
    }
    review.append(details);
  }
}

function navigateExam(index) {
  if (!tickExam() || !stage().ids[index]) return;
  stage().index = index;
  closeExamDialogs();
  persistExam();
  showExamQuestion();
}

$('#exam-kind').onchange = () => renderExamOptions();
$('#original-set').onchange = $('#original-area').onchange = () => renderExamOptions(true);
$('#original-variants').onchange = () => renderExamOptions();
$('#exam-overview').onclick = event => {
  const button = event.target.closest('[data-exam-index]');
  if (button) navigateExam(Number(button.dataset.examIndex));
};
$('#exam-prev').onclick = () => navigateExam(stage().index - 1);
$('#exam-next').onclick = () => navigateExam(stage().index + 1);
$('#exam-mark').onchange = event => toggleCurrentId('marked', event.target.checked);
$('#exam-drop').onchange = event => toggleCurrentId('dropped', event.target.checked);
$('#quit-exam').onclick = showSubmission;
$('#exam-continue').onclick = () => $('#exam-submit-panel').close();
$('#abort-exam').onclick = $('#abort-exam-between').onclick = showAbortExam;
$('#exam-abort-cancel').onclick = () => $('#exam-abort-panel').close();
$('#exam-abort-confirm').onclick = abortExam;
$('#exam-confirm').onclick = () => { if (tickExam() && !missingDrops(stage(), [...stage().dropped, ...automaticDrops(stage())])) gradeStage(); };
$('#exam-next-section').onclick = () => { examAttempt.active++; openStage(); };
$('#restart-exam').onclick = () => {
  clearExamAttempt();
  renderExamOptions();
};
startExamBtn.onclick = startExam;

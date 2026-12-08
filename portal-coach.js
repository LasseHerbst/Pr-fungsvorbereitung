'use strict';

const coachDay = 86_400_000;
const coachReasons = { guess: 'Geraten', reasoning: 'Denkfehler', gap: 'Thema nicht verstanden' };
let activeCoachOptions = null;

function coachStorageKey() {
  return currentProfile ? 'eat-coach-v1:' + encodeURIComponent(String(currentProfile.id)) : null;
}

function readCoachState() {
  const key = coachStorageKey();
  const empty = { noCalculation: false, reviews: {}, temporary: false };
  if (!key) return empty;
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      return {
        noCalculation: saved.noCalculation === true,
        reviews: saved.reviews && typeof saved.reviews === 'object' && !Array.isArray(saved.reviews) ? saved.reviews : {},
        temporary: false
      };
    }
  } catch {
    return { ...empty, temporary: true };
  }
  return empty;
}

function writeCoachState(state) {
  const key = coachStorageKey();
  if (!key) return false;
  try {
    localStorage.setItem(key, JSON.stringify({ noCalculation: state.noCalculation, reviews: state.reviews }));
    return true;
  } catch {
    return false;
  }
}

function applyCoachPreference() {
  $('#quiz-no-calculation').checked = readCoachState().noCalculation;
}

function saveCoachPreference(checked) {
  const state = readCoachState();
  state.noCalculation = checked;
  return writeCoachState(state);
}

function coachTopics(question) {
  return Array.isArray(question.metadata.topics) ? question.metadata.topics.filter(topic => typeof topic === 'string') : [];
}

function coachGroups(state, options = {}, now = Date.now()) {
  const topics = new Set(options.topics || []);
  const areas = new Set(options.areas || []);
  const questionIds = new Set((options.questionIds || []).map(Number));
  const exactOrder = new Map([...questionIds].map((id, index) => [id, index]));
  const targeted = topics.size > 0 || areas.size > 0 || questionIds.size > 0;
  const groups = new Map();
  for (const question of questions.filter(allowedInPractice)) {
    const group = getQuestionGroup(question);
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(question);
  }
  const items = [...groups.values()].filter(group => group.length <= 5 && group.every(question =>
    ['multiple_choice', 'calculation'].includes(question.questionType)
    && (!state.noCalculation || question.questionType !== 'calculation')
  )).map(group => {
    const reviews = group.map(question => {
      const sessionReview = state.reviews[question.id];
      const performance = getPerformance(question);
      if (sessionReview && Number.isFinite(sessionReview.due)) {
        return { question, due: sessionReview.due <= now && sessionReview.level < 2, at: sessionReview.due, fresh: !performance.answered };
      }
      return { question, due: performance.wrong > 0, at: 0, fresh: !performance.answered };
    });
    const exactRank = Math.min(...group.map(q => exactOrder.get(Number(q.id)) ?? Infinity));
    const exact = Number.isFinite(exactRank);
    const matched = exact || group.some(q => areas.has(q.metadata.area) || coachTopics(q).some(t => topics.has(t)));
    return {
      questions: [...group].sort((a, b) => (a.metadata.order ?? 0) - (b.metadata.order ?? 0)),
      reviews,
      due: reviews.some(q => q.due),
      fresh: reviews.every(q => q.fresh),
      earliest: Math.min(...reviews.filter(q => q.due).map(q => q.at)),
      exact,
      exactRank,
      matched
    };
  });

  // Preserve shared scenarios. Never fill a short round with reviews before they are due.
  const relevant = items.filter(group => (targeted ? group.matched : group.due || group.fresh));
  const due = relevant.filter(group => group.due).sort((a, b) => a.earliest - b.earliest);
  const topicWeight = new Map();
  for (const group of due) for (const item of group.reviews) {
    if (!item.due) continue;
    for (const topic of coachTopics(item.question)) {
      topicWeight.set(topic, (topicWeight.get(topic) || 0) + 1);
    }
  }
  const weights = group => Math.max(0, ...group.questions.flatMap(coachTopics).map(topic => topicWeight.get(topic) || 0));
  const fresh = relevant.filter(group => group.fresh && !group.due).sort((a, b) => weights(b) - weights(a));
  const queue = [];
  const selected = new Set();
  const take = (groupList, ceiling) => {
    for (const group of groupList) {
      if (selected.has(group) || queue.length + group.questions.length > ceiling) continue;
      selected.add(group);
      queue.push(...group.questions);
    }
  };
  if (targeted) {
    const priority = [...relevant].sort((a, b) => (a.exactRank - b.exactRank) || (Number(b.due) - Number(a.due)) || (Number(b.fresh) - Number(a.fresh)));
    const cover = predicate => {
      if (queue.some(predicate)) return;
      const best = priority.find(group => !selected.has(group) && group.questions.some(predicate) && (group.questions.length + queue.length <= 5));
      if (best) take([best], 5);
    };
    for (const topic of topics) cover(question => coachTopics(question).includes(topic));
    for (const area of areas) cover(question => question.metadata.area === area);
    take(priority.filter(group => group.exact), 5);
  }
  take(due, fresh.length ? 3 : 5);
  take(fresh, 5);
  take(due, 5);
  if (targeted) take(relevant, 5);
  const chosen = [...selected].flatMap(group => group.reviews);
  const chosenTopics = new Map();
  for (const question of queue) for (const topic of coachTopics(question)) {
    chosenTopics.set(topic, (chosenTopics.get(topic) || 0) + 1);
  }
  const [focus] = [...chosenTopics].sort((a, b) => b[1] - a[1])[0] || [];
  return {
    queue,
    focus,
    due: chosen.filter(q => q.due).length,
    fresh: chosen.filter(q => q.fresh && !q.due).length
  };
}

function coachElement(tag, text, className = '') {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function renderLernCoach(restoreFocus = false, focusMessage = '') {
  const mount = $('#coach-home');
  if (!mount) return;
  mount.replaceChildren();
  if (!currentProfile) return;
  const state = readCoachState();
  const plan = coachGroups(state);
  const card = coachElement('section', '', 'coach-card');
  card.setAttribute('aria-labelledby', 'coach-title');
  const lead = coachElement('div', '', 'coach-lead');
  const forename = String(currentProfile.display_name || '').trim().split(/\s+/)[0];
  const title = coachElement('h3', forename ? 'Heute üben, ' + forename : 'Heute üben');
  title.id = 'coach-title';
  const lines = [];
  if (plan.due) lines.push(plan.due === 1 ? '1 Fehler fällig' : `${plan.due} Fehler fällig`);
  if (plan.fresh) lines.push(plan.fresh === 1 ? '1 neue Frage' : `${plan.fresh} neue Fragen`);
  const summary = coachElement('p', plan.queue.length
    ? `${lines.join(' · ')} · ca. ${plan.queue.length * 2} Min.`
    : 'Keine Wiederholungen fällig und keine neuen Fragen für diese Einstellung.');
  summary.id = 'coach-summary';
  summary.setAttribute('role', 'status');
  lead.append(title, summary);
  if (plan.focus) lead.append(coachElement('p', 'Schwerpunkt: ' + plan.focus, 'coach-topic'));

  const action = coachElement('button', 'Lernrunde starten', 'coach-action');
  action.type = 'button';
  action.setAttribute('aria-describedby', 'coach-summary');
  action.disabled = !plan.queue.length;
  action.onclick = () => {
    if (!startCoachRound()) summary.textContent = 'Momentan sind keine passenden Fragen verfügbar.';
  };
  const top = coachElement('div', '', 'coach-top');
  top.append(lead, action);

  const preferences = coachElement('div', '', 'coach-preferences');
  const label = coachElement('label');
  const checkbox = coachElement('input');
  checkbox.id = 'coach-no-calculation';
  checkbox.type = 'checkbox';
  checkbox.checked = state.noCalculation;
  checkbox.onchange = () => {
    if (saveCoachPreference(checkbox.checked)) {
      applyCoachPreference();
      renderLernCoach(true);
    } else {
      checkbox.checked = state.noCalculation;
      renderLernCoach(true, 'Die Einstellung konnte im Browser nicht gespeichert werden.');
    }
  };
  label.append(checkbox, document.createTextNode(' Ohne Rechenaufgaben lernen'));
  const privacy = coachElement('p', focusMessage || (state.temporary
    ? 'Die Wiedervorlage kann in diesem Browser nicht gespeichert werden.'
    : 'Wiedervorlage und Einstellung bleiben in diesem Browser. Originalprüfungen bleiben unverändert.'));
  if (focusMessage) privacy.setAttribute('role', 'status');
  preferences.append(label, privacy);
  card.append(top, preferences);
  mount.append(card);
  if (restoreFocus) checkbox.focus();
}

function startCoachRound(options = {}) {
  if (!currentProfile || (examAttempt && !examAttempt.stages.every(stage => stage.submitted))) return false;
  const { queue } = coachGroups(readCoachState(), options);
  if (!queue.length) return false;
  activeCoachOptions = options;
  showSection('quiz');
  beginQuizRound(queue);
  quizQuestionText.tabIndex = -1;
  quizQuestionText.focus();
  return true;
}

document.addEventListener('portal:coach-start', event => {
  if (!startCoachRound(event.detail || {}) && event.cancelable) event.preventDefault();
});

function coachRecordAnswer(question, correct, container, now = Date.now()) {
  if (!currentProfile || !Number.isSafeInteger(Number(question.id))) return;
  const state = readCoachState();
  const entry = state.reviews[question.id];
  let message = '';
  if (!correct) {
    state.reviews[question.id] = { due: now + coachDay, level: 0, reason: entry?.reason || '' };
    message = 'Wiedervorlage in einem Tag.';
  } else if (entry && entry.level < 2 && entry.due <= now) {
    const level = Math.min(2, (Number(entry.level) || 0) + 1);
    state.reviews[question.id] = { ...entry, level, due: now + (level === 1 ? 3 : 0) * coachDay };
    message = level === 2 ? 'Sitzt: zweimal mit Abstand richtig gelöst.' : 'Erste Wiederholung richtig. In drei Tagen noch einmal.';
  } else if (correct && !entry && getPerformance(question).wrong > 0) {
    state.reviews[question.id] = { due: now + 3 * coachDay, level: 1, reason: '' };
    message = 'Erste Wiederholung richtig. In drei Tagen noch einmal.';
  }
  if (!message) return;

  const review = coachElement('div', '', 'coach-review');
  const status = coachElement('p', writeCoachState(state) ? message : 'Wiedervorlage konnte in diesem Browser nicht gespeichert werden.');
  status.setAttribute('role', 'status');
  review.append(status);
  if (!correct) {
    const label = coachElement('label', 'Warum war’s falsch? (optional)');
    label.htmlFor = 'quiz-coach-reason';
    const picker = coachElement('select');
    picker.id = 'quiz-coach-reason';
    for (const [value, text] of [['', 'Kein Grund ausgewählt'], ...Object.entries(coachReasons)]) {
      const option = coachElement('option', text);
      option.value = value;
      picker.append(option);
    }
    picker.value = state.reviews[question.id].reason;
    const owner = coachStorageKey();
    picker.onchange = () => {
      if (coachStorageKey() !== owner) return;
      const latest = readCoachState();
      if (!latest.reviews[question.id]) return;
      latest.reviews[question.id].reason = picker.value;
      status.textContent = writeCoachState(latest)
        ? (picker.value ? 'Fehlergrund gespeichert. ' + message : 'Fehlergrund entfernt. ' + message)
        : 'Fehlergrund konnte nicht gespeichert werden.';
    };
    review.append(label, picker);
  }
  container.append(review);
}

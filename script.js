const SUPABASE_URL = 'https://hhegggvsrcwyzbpyblxt.supabase.co';
const SUPABASE_KEY = 'sb_publishable_sv3o_ptV675_kwnGUYyVsg_u6JjFDxp';
const IMAGE_BUCKET = 'question-images';

const ADMIN_PROFILE_ID = 1;

let session = null;
let sessionRefresh = null;
let loginEvents = [];
let questions = [];
let personalStats = new Map();
let favoriteQuestionIds = new Set();
let currentProfile = null;
let categories = [];
let quizQueue = [];
let quizResults = [];
let currentQuestionIndex = 0;
let score = 0;
let selectedImageFile = null;
let examQueue = [];
let examResults = [];
let examQuestionIndex = 0;
let examScore = 0;
let examTimerId = null;
let examDeadline = null;

const $ = selector => document.querySelector(selector);
const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const loginOverlay = $('#login-overlay');
const loginForm = $('#login-form');
const loginEmail = $('#login-email');
const loginPassword = $('#login-password');
const loginError = $('#login-error');
const loginSubmit = $('#login-submit');
const currentUserLabel = $('#current-user-label');
const switchProfileBtn = $('#switch-profile');
const themeToggle = $('#theme-toggle');

const btnEditor = $('#btn-editor');
const btnQuiz = $('#btn-quiz');
const btnExam = $('#btn-exam');
const btnLogins = $('#btn-logins');
const btnStats = $('#btn-stats');
const editorSection = $('#editor-section');
const quizSection = $('#quiz-section');
const examSection = $('#exam-section');
const loginHistorySection = $('#login-history-section');
const statsSection = $('#stats-section');

const questionForm = $('#question-form');
const questionText = $('#question-text');
const questionType = $('#question-type');
const choiceFields = $('#choice-fields');
const calculationFields = $('#calculation-fields');
const correctValueInput = $('#correct-value');
const unitInput = $('#answer-unit');
const toleranceInput = $('#answer-tolerance');
const solutionInput = $('#solution-path');
const questionError = $('#question-error');
const questionCategory = $('#question-category');
const categorySuggestions = $('#category-suggestions');
const questionImage = $('#question-image');
const imagePreview = $('#image-preview');
const answersContainer = $('#answers-container');
const addAnswerBtn = $('#add-answer');
const clearFormBtn = $('#clear-form');
const questionsList = $('#questions-list');
const questionCount = $('#question-count');
const filterCategory = $('#filter-category');

const quizStart = $('#quiz-start');
const quizActive = $('#quiz-active');
const quizEnd = $('#quiz-end');
const quizCategoryFilter = $('#quiz-category-filter');
const quizModeFilter = $('#quiz-mode-filter');
const startQuizBtn = $('#start-quiz');
const quitQuizBtn = $('#quit-quiz');
const restartQuizBtn = $('#restart-quiz');
const quizProgress = $('#quiz-progress');
const quizCategoryBadge = $('#quiz-category-badge');
const quizQuestionText = $('#quiz-question-text');
const quizQuestionImage = $('#quiz-question-image');
const quizAnswers = $('#quiz-answers');
const quizFeedback = $('#quiz-feedback');
const nextQuestionBtn = $('#next-question');
const quizResult = $('#quiz-result');
const quizCategoryResult = $('#quiz-category-result');

const statsUserInfo = $('#stats-user-info');
const statTotalQuestions = $('#stat-total-questions');
const statTotalAnswered = $('#stat-total-answered');
const statCorrect = $('#stat-correct');
const statWrong = $('#stat-wrong');
const statAccuracy = $('#stat-accuracy');
const weakQuestionsList = $('#weak-questions-list');
const categoryStatsList = $('#category-stats-list');
const allQuestionsStats = $('#all-questions-stats');
const statsFilterCategory = $('#stats-filter-category');
const statsFilterPerformance = $('#stats-filter-performance');
const resetStatsBtn = $('#reset-stats');

const examStart = $('#exam-start');
const examActive = $('#exam-active');
const examEnd = $('#exam-end');
const examCategoryFilter = $('#exam-category-filter');
const examModeFilter = $('#exam-mode-filter');
const examDuration = $('#exam-duration');
const startExamBtn = $('#start-exam');
const quitExamBtn = $('#quit-exam');
const restartExamBtn = $('#restart-exam');
const examPrintBtn = $('#exam-print');
const examPrintAnswers = $('#exam-print-answers');
const examProgress = $('#exam-progress');
const examCategoryBadge = $('#exam-category-badge');
const examTimer = $('#exam-timer');
const examQuestionText = $('#exam-question-text');
const examQuestionImage = $('#exam-question-image');
const examAnswers = $('#exam-answers');
const examFeedback = $('#exam-feedback');
const examNextBtn = $('#exam-next');
const examResult = $('#exam-result');
const examCategoryResult = $('#exam-category-result');

const loginHistoryProfile = $('#login-history-profile');
const loginHistoryFrom = $('#login-history-from');
const loginHistoryTo = $('#login-history-to');
const loginHistorySync = $('#login-history-sync');
const loginHistoryExport = $('#login-history-export');
const loginHistoryList = $('#login-history-list');

async function authRequest(path, body, token) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/${path}`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) {
    const error = new Error(`Anmeldedienst meldet HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

async function authHeaders() {
  const active = session;
  if (!active) throw new Error('Keine aktive Anmeldung.');
  if (Number(active.expires_at) <= Date.now() / 1000 + 60) {
    sessionRefresh ??= authRequest('token?grant_type=refresh_token', { refresh_token: active.refresh_token })
      .then(updated => { if (session === active) session = updated; })
      .finally(() => { sessionRefresh = null; });
    await sessionRefresh;
    if (session?.user.id !== active.user.id) throw new Error('Anmeldung beendet.');
  }
  return { apikey: SUPABASE_KEY, Authorization: `Bearer ${session.access_token}` };
}

async function api(path, options = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers: {
      ...await authHeaders(),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...(options.headers || {})
    }
  });
  if (!response.ok) {
    const error = new Error((await response.text()) || `Datenbankfehler (${response.status})`);
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  const type = response.headers.get('content-type') || '';
  return type.includes('application/json') ? response.json() : null;
}

function parseDecimal(input) {
  const text = input.trim();
  if (!/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(text)) return null;
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

function isCorrectAnswer(question, answer) {
  if (answer.type === 'choice') return answer.index === question.correctIndex;
  if (!Number.isFinite(question.correctValue)) return false;
  if (question.tolerance === 0) return answer.value === question.correctValue;
  const difference = Math.abs(answer.value - question.correctValue);
  const roundingError = Number.EPSILON * Math.max(Math.abs(answer.value), Math.abs(question.correctValue), question.tolerance);
  return difference <= question.tolerance || difference - question.tolerance <= roundingError;
}

function imageUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value.startsWith('questions/')
      ? `${SUPABASE_URL}/storage/v1/object/public/${IMAGE_BUCKET}/${value}`
      : value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

function showQuestionImage(element, url) {
  element.style.display = url ? 'block' : 'none';
  if (url) element.src = url;
  else element.removeAttribute('src');
}

function normalizeQuestion(row) {
  return {
    id: Number(row.id),
    text: row.text || '',
    category: row.category || null,
    image: imageUrl(row.image),
    answers: Array.isArray(row.answers) ? row.answers.map(answer => answer ?? '') : [],
    correctIndex: Number.isInteger(Number(row.correct_index)) ? Number(row.correct_index) : 0,
    questionType: row.question_type === 'calculation' ? 'calculation' : 'multiple_choice',
    correctValue: row.correct_value === null || row.correct_value === undefined ? null : Number(row.correct_value),
    answerUnit: row.answer_unit || '',
    tolerance: Number(row.tolerance) || 0,
    solutionPath: row.solution_path || ''
  };
}

async function loadQuestions() {
  const rows = await api('questions?select=*&order=created_at.desc');
  return (rows || []).map(normalizeQuestion);
}

async function loadPersonalStats() {
  if (!currentProfile) return;
  try {
    const rows = await api(`user_question_stats?select=question_id,correct_count,wrong_count,last_answered_at&profile_id=eq.${currentProfile.id}`);
    personalStats = new Map((rows || []).map(row => [Number(row.question_id), {
      correct: Number(row.correct_count) || 0,
      wrong: Number(row.wrong_count) || 0,
      lastAnsweredAt: row.last_answered_at || null
    }]));
  } catch (error) {
    console.warn('Statistik konnte nicht geladen werden.', error);
    personalStats = new Map();
  }
}

async function loadFavorites() {
  if (!currentProfile) return;
  try {
    const rows = await api(`user_question_favorites?select=question_id&profile_id=eq.${currentProfile.id}`);
    favoriteQuestionIds = new Set((rows || []).map(row => Number(row.question_id)));
  } catch (error) {
    console.warn('Merkliste konnte nicht geladen werden.', error);
    favoriteQuestionIds = new Set();
  }
}

async function saveQuestion(question) {
  const rows = await api('questions', {
    method: 'POST',
    body: JSON.stringify({
      text: question.text,
      category: question.category,
      image: question.image,
      answers: question.answers,
      correct_index: question.correctIndex,
      question_type: question.questionType || 'multiple_choice',
      correct_value: question.correctValue,
      answer_unit: question.answerUnit || null,
      tolerance: question.tolerance || 0,
      solution_path: question.solutionPath || null,
      stats_correct: 0,
      stats_wrong: 0
    })
  });
  return rows?.[0];
}

async function deleteQuestion(id) {
  await api('rpc/delete_group_question', {
    method: 'POST',
    body: JSON.stringify({ target_question: Number(id) })
  });
}

async function savePersonalStat(questionId, correct) {
  await api('rpc/record_question_answer', {
    method: 'POST',
    body: JSON.stringify({ answered_question: questionId, was_correct: correct })
  });
}

async function resetPersonalStats() {
  await api(`user_question_stats?profile_id=eq.${currentProfile.id}`, { method: 'DELETE' });
  personalStats = new Map();
}

function isFavorite(id) {
  return favoriteQuestionIds.has(Number(id));
}

async function toggleFavorite(id) {
  if (!currentProfile) return;
  const questionId = Number(id);
  try {
    if (isFavorite(questionId)) {
      await api(`user_question_favorites?profile_id=eq.${currentProfile.id}&question_id=eq.${questionId}`, { method: 'DELETE' });
      favoriteQuestionIds.delete(questionId);
    } else {
      await api('user_question_favorites', {
        method: 'POST',
        body: JSON.stringify({ profile_id: currentProfile.id, question_id: questionId })
      });
      favoriteQuestionIds.add(questionId);
    }
    renderQuestionsList();
    renderStatistics();
  } catch (error) {
    console.error(error);
    alert('Die Merkliste konnte nicht gespeichert werden.');
  }
}

function compressImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Das Bild konnte nicht gelesen werden.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error('Das Bild ist ungültig.'));
      image.onload = () => {
        const maxSize = 1600;
        let width = image.width;
        let height = image.height;
        if (width > maxSize || height > maxSize) {
          const ratio = Math.min(maxSize / width, maxSize / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(image, 0, 0, width, height);
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Bild konnte nicht komprimiert werden.')), 'image/jpeg', 0.82);
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function uploadImageToStorage(file) {
  const blob = await compressImage(file);
  const objectPath = `questions/${Date.now()}-${crypto.randomUUID()}.jpg`;
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${IMAGE_BUCKET}/${objectPath}`, {
    method: 'POST',
    headers: {
      ...await authHeaders(),
      'Content-Type': 'image/jpeg',
      'x-upsert': 'false'
    },
    body: blob
  });
  if (!response.ok) throw new Error((await response.text()) || 'Bild-Upload wurde abgelehnt.');
  return `${SUPABASE_URL}/storage/v1/object/public/${IMAGE_BUCKET}/${objectPath}`;
}

async function removeUploadedImage(url) {
  const path = new URL(url).pathname.split('/').slice(-2).join('/');
  const response = await fetch(`${SUPABASE_URL}/storage/v1/object/${IMAGE_BUCKET}`, {
    method: 'DELETE',
    headers: { ...await authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: [path] })
  });
  if (!response.ok) throw new Error('Das ungenutzte Bild konnte nicht entfernt werden.');
}

function loadTheme() {
  const theme = localStorage.getItem('examAppTheme') || 'light';
  document.documentElement.setAttribute('data-theme', theme);
  const icon = $('.theme-icon');
  if (icon) icon.textContent = theme === 'dark' ? '☀️' : '🌙';
}

function extractCategories() {
  categories = [...new Set(questions.map(question => question.category?.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'de'));
}

function setSelectOptions(select, oldValue = '') {
  if (!select) return;
  select.innerHTML = '<option value="">Alle Kategorien</option>' + categories
    .map(category => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`)
    .join('');
  if (categories.includes(oldValue)) select.value = oldValue;
}

function renderCategoryFilters() {
  setSelectOptions(filterCategory, filterCategory?.value);
  setSelectOptions(quizCategoryFilter, quizCategoryFilter?.value);
  setSelectOptions(statsFilterCategory, statsFilterCategory?.value);
  setSelectOptions(examCategoryFilter, examCategoryFilter?.value);
}

function renderCategorySuggestions() {
  if (!categorySuggestions) return;
  categorySuggestions.innerHTML = '';
  categories.forEach(category => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'category-suggestion';
    button.textContent = category;
    button.addEventListener('click', () => { questionCategory.value = category; });
    categorySuggestions.appendChild(button);
  });
}

function showLogin() {
  loginPassword.value = '';
  loginError.textContent = '';
  loginOverlay.classList.remove('hidden');
  $('header').inert = true;
  $('main').inert = true;
  loginEmail.focus();
}

function hideLogin() {
  loginOverlay.classList.add('hidden');
  $('header').inert = false;
  $('main').inert = false;
  btnEditor.focus();
}

function showSection(section) {
  if (section === 'logins' && !isAdmin()) return;
  const sections = {
    editor: editorSection,
    quiz: quizSection,
    exam: examSection,
    logins: loginHistorySection,
    stats: statsSection
  };
  const buttons = {
    editor: btnEditor,
    quiz: btnQuiz,
    exam: btnExam,
    logins: btnLogins,
    stats: btnStats
  };
  Object.entries(sections).forEach(([name, element]) => {
    if (element) element.style.display = name === section ? 'block' : 'none';
    if (buttons[name]) buttons[name].classList.toggle('active', name === section);
  });
  if (section === 'stats') renderStatistics();
  if (section === 'logins') void syncLoginHistory();
}

function updateQuestionType() {
  const calculation = questionType.value === 'calculation';
  choiceFields.hidden = choiceFields.disabled = calculation;
  calculationFields.hidden = calculationFields.disabled = !calculation;
  questionError.textContent = '';
}

function resetQuestionForm() {
  questionForm.reset();
  imagePreview.replaceChildren();
  selectedImageFile = null;
  resetAnswersToDefault();
  updateQuestionType();
}

function resetAnswersToDefault() {
  answersContainer.innerHTML = '';
  for (let index = 0; index < 4; index++) addAnswerRow(index, index === 0);
  updateRemoveButtons();
}

function addAnswerRow(index, checked = false) {
  const row = document.createElement('div');
  row.className = 'answer-row';
  row.innerHTML = `
    <input type="text" class="answer-input" placeholder="Antwort ${index + 1}" required />
    <label class="correct-choice"><input type="radio" name="correct-answer" value="${index}" ${checked ? 'checked' : ''} /> Richtig</label>
    <button type="button" class="remove-answer" aria-label="Antwort entfernen">&times;</button>`;
  answersContainer.appendChild(row);
}

function updateRemoveButtons() {
  const rows = [...answersContainer.querySelectorAll('.answer-row')];
  rows.forEach(row => { row.querySelector('.remove-answer').disabled = rows.length <= 2; });
}

function reindexAnswers() {
  const rows = [...answersContainer.querySelectorAll('.answer-row')];
  const selected = rows.find(row => row.querySelector('input[type="radio"]').checked) || rows[0];
  rows.forEach((row, index) => {
    row.querySelector('.answer-input').placeholder = `Antwort ${index + 1}`;
    const radio = row.querySelector('input[type="radio"]');
    radio.value = index;
    radio.checked = row === selected;
  });
}

function answerListHtml(question) {
  if (question.questionType === 'calculation') {
    const unit = question.answerUnit ? ` ${escapeHtml(question.answerUnit)}` : '';
    return `<p class="muted-text">Rechenaufgabe: Lösung ${question.correctValue ?? '—'}${unit}</p>`;
  }
  return `<ul>${question.answers.map((answer, index) => `<li>${index === question.correctIndex ? '●' : '○'} ${escapeHtml(answer)}</li>`).join('')}</ul>`;
}

function renderQuestionsList() {
  if (!questionsList) return;
  const category = filterCategory?.value || '';
  const visible = category ? questions.filter(question => question.category === category) : questions;
  if (questionCount) questionCount.textContent = `${visible.length} von ${questions.length} Fragen`;
  if (!visible.length) {
    questionsList.innerHTML = '<div class="empty-stats">Noch keine Fragen in dieser Kategorie.</div>';
    return;
  }
  questionsList.innerHTML = visible.map((question, index) => {
    const badge = question.category ? `<span class="category-badge">${escapeHtml(question.category)}</span>` : '';
    const image = question.image ? `<img src="${escapeHtml(question.image)}" alt="Fragebild" loading="lazy" />` : '';
    return `<article class="question-card">
      <div class="question-card-header"><strong>Frage ${index + 1}</strong><div class="question-card-actions">${badge}<button class="favorite-button ${isFavorite(question.id) ? 'active' : ''}" type="button" data-favorite-id="${question.id}" title="Merkliste">${isFavorite(question.id) ? '★' : '☆'}</button></div></div>
      <p>${escapeHtml(question.text)}</p>${image}${answerListHtml(question)}
      <button class="delete-question" type="button" data-id="${question.id}">Frage löschen</button>
    </article>`;
  }).join('');
  questionsList.querySelectorAll('[data-favorite-id]').forEach(button => button.addEventListener('click', () => toggleFavorite(button.dataset.favoriteId)));
  questionsList.querySelectorAll('.delete-question').forEach(button => button.addEventListener('click', async () => {
    if (!confirm('Möchtest du diese Frage für alle löschen?')) return;
    try {
      await deleteQuestion(button.dataset.id);
      questions = questions.filter(question => question.id !== Number(button.dataset.id));
      favoriteQuestionIds.delete(Number(button.dataset.id));
      personalStats.delete(Number(button.dataset.id));
      extractCategories();
      renderCategoryFilters();
      renderCategorySuggestions();
      renderQuestionsList();
      renderStatistics();
    } catch (error) {
      console.error(error);
      alert('Die Frage konnte nicht gelöscht werden.');
    }
  }));
}

function getPerformance(question) {
  const stored = personalStats.get(Number(question.id));
  const correct = Number(stored?.correct) || 0;
  const wrong = Number(stored?.wrong) || 0;
  const answered = correct + wrong;
  return { correct, wrong, answered, accuracy: answered ? Math.round(correct / answered * 100) : null };
}

function createWeakQueue(source) {
  return source.flatMap(question => {
    const stats = getPerformance(question);
    const copies = stats.answered === 0 ? 2 : stats.accuracy < 40 ? 4 : stats.accuracy < 70 ? 3 : stats.accuracy < 90 ? 2 : 1;
    return Array(copies).fill(question);
  });
}

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const random = Math.floor(Math.random() * (index + 1));
    [result[index], result[random]] = [result[random], result[index]];
  }
  return result;
}

function selectedQuestions(category, mode) {
  let selected = category ? questions.filter(question => question.category === category) : [...questions];
  if (mode === 'favorites') selected = selected.filter(question => isFavorite(question.id));
  if (mode === 'weak') selected = createWeakQueue(selected);
  return shuffle(selected);
}

function showQuizStart() {
  quizStart.style.display = 'block';
  quizActive.style.display = 'none';
  quizEnd.style.display = 'none';
}

function showQuizActive() {
  quizStart.style.display = 'none';
  quizActive.style.display = 'block';
  quizEnd.style.display = 'none';
}

function startQuiz() {
  quizQueue = selectedQuestions(quizCategoryFilter.value, quizModeFilter.value);
  if (!quizQueue.length) {
    alert(quizModeFilter.value === 'favorites' ? 'Deine Merkliste enthält für diese Auswahl noch keine Fragen.' : 'Für diese Auswahl gibt es keine Fragen.');
    return;
  }
  quizResults = [];
  currentQuestionIndex = 0;
  score = 0;
  showQuizActive();
  showQuestion();
}

function showQuestion() {
  const question = quizQueue[currentQuestionIndex];
  quizProgress.textContent = `Frage ${currentQuestionIndex + 1} von ${quizQueue.length}`;
  quizCategoryBadge.textContent = question.category || 'Ohne Kategorie';
  quizQuestionText.textContent = question.text;
  showQuestionImage(quizQuestionImage, question.image);
  quizAnswers.innerHTML = '';
  quizFeedback.className = 'quiz-feedback';
  quizFeedback.textContent = '';
  nextQuestionBtn.style.display = 'none';
  renderInteractiveAnswer(question, quizAnswers, result => answerQuizQuestion(question, result));
}

function renderInteractiveAnswer(question, container, onAnswer) {
  if (question.questionType === 'calculation') {
    const wrapper = document.createElement('div');
    const inputId = `${container.id}-value`;
    const unit = question.answerUnit ? ` (${question.answerUnit})` : '';
    wrapper.innerHTML = `<label for="${inputId}">Dein Ergebnis${escapeHtml(unit)}</label>
      <div class="calculation-answer">
        <input id="${inputId}" type="text" inputmode="decimal" placeholder="z. B. 12,5" />
        <button type="button" class="quiz-answer-btn">Antwort abgeben</button>
      </div>
      <p class="form-error" aria-live="polite"></p>`;
    const input = wrapper.querySelector('input');
    const button = wrapper.querySelector('button');
    const error = wrapper.querySelector('.form-error');
    const submit = () => {
      if (button.disabled) return;
      const value = parseDecimal(input.value);
      if (value === null) {
        error.textContent = 'Gib eine Zahl mit Komma oder Punkt ein.';
        input.focus();
        return;
      }
      error.textContent = '';
      button.disabled = true;
      input.disabled = true;
      onAnswer({ type: 'calculation', value, button });
    };
    button.addEventListener('click', submit);
    input.addEventListener('keydown', event => { if (event.key === 'Enter') submit(); });
    container.appendChild(wrapper);
    return;
  }
  shuffle(question.answers.map((answer, index) => ({ answer, index })).filter(item => item.answer)).forEach(item => {
    const button = document.createElement('button');
    button.className = 'quiz-answer-btn';
    button.type = 'button';
    button.textContent = item.answer;
    button.dataset.answerIndex = item.index;
    button.addEventListener('click', () => onAnswer({ type: 'choice', index: item.index, button }));
    container.appendChild(button);
  });
}

function trackAnswer(question, correct) {
  const stats = getPerformance(question);
  if (correct) stats.correct++;
  else stats.wrong++;
  personalStats.set(question.id, stats);
  const profile = currentProfile;
  void savePersonalStat(question.id, correct).catch(error => {
    console.error('Antwortstatistik konnte nicht gespeichert werden.', error);
    if (currentProfile === profile) $('#app-status').textContent = 'Die letzte Antwort konnte nicht in deiner Statistik gespeichert werden.';
  });
}

function answerQuizQuestion(question, result) {
  const buttons = [...quizAnswers.querySelectorAll('button')];
  buttons.forEach(button => { button.disabled = true; });
  const correct = isCorrectAnswer(question, result);
  if (correct) score++;
  result.button.classList.add(correct ? 'correct' : 'wrong');

  if (!correct && result.type === 'choice') {
    buttons.find(button => Number(button.dataset.answerIndex) === question.correctIndex)?.classList.add('correct');
  }
  quizFeedback.textContent = correct ? 'Richtig!' : 'Leider falsch.';
  quizFeedback.className = `quiz-feedback show ${correct ? 'correct' : 'wrong'}`;
  if (question.questionType === 'calculation') {
    const unit = question.answerUnit ? ` ${question.answerUnit}` : '';
    const solution = document.createElement('div');
    solution.className = 'solution-box';
    solution.textContent = `Richtiges Ergebnis: ${question.correctValue ?? '–'}${unit}`;
    if (question.solutionPath) solution.textContent += `\n\n${question.solutionPath}`;
    quizFeedback.appendChild(solution);
  }
  quizResults.push({ category: question.category || 'Ohne Kategorie', correct });
  trackAnswer(question, correct);
  nextQuestionBtn.style.display = 'inline-block';
}

function nextQuestion() {
  currentQuestionIndex++;
  if (currentQuestionIndex >= quizQueue.length) showQuizEnd();
  else showQuestion();
}

function showQuizEnd() {
  quizStart.style.display = 'none';
  quizActive.style.display = 'none';
  quizEnd.style.display = 'block';
  quizResult.textContent = `Du hast ${score} von ${quizQueue.length} Fragen richtig beantwortet.`;
  renderCategoryResult(quizCategoryResult, quizResults);
  renderStatistics();
}

function renderCategoryResult(container, results) {
  const groups = {};
  results.forEach(item => {
    if (!groups[item.category]) groups[item.category] = { correct: 0, total: 0 };
    groups[item.category].total++;
    if (item.correct) groups[item.category].correct++;
  });
  const rows = Object.entries(groups).map(([category, data]) => `<li>${escapeHtml(category)}: ${data.correct}/${data.total} richtig</li>`).join('');
  container.innerHTML = rows ? `<h4>Ergebnis nach Kategorien</h4><ul>${rows}</ul>` : '';
}

function renderStatistics() {
  if (!currentProfile) return;
  const totals = questions.reduce((sum, question) => {
    const stats = getPerformance(question);
    sum.correct += stats.correct;
    sum.wrong += stats.wrong;
    return sum;
  }, { correct: 0, wrong: 0 });
  const answered = totals.correct + totals.wrong;
  statTotalQuestions.textContent = questions.length;
  statTotalAnswered.textContent = answered;
  statCorrect.textContent = totals.correct;
  statWrong.textContent = totals.wrong;
  statAccuracy.textContent = `${answered ? Math.round(totals.correct / answered * 100) : 0}%`;
  statsUserInfo.textContent = `Persönliche Lernergebnisse von ${currentProfile.display_name}. ${favoriteQuestionIds.size} Fragen sind in deiner Merkliste.`;
  renderWeakQuestions();
  renderCategoryStats();
  renderDetailedStats();
}

function createStatCard(question) {
  const stats = getPerformance(question);
  const status = stats.answered === 0 ? 'neutral' : stats.wrong > stats.correct ? 'weak' : 'good';
  const accuracy = stats.accuracy === null ? 'Noch nicht beantwortet' : `${stats.accuracy}% richtig`;
  return `<article class="question-stat-card ${status}"><div class="question-stat-header"><strong>Frage</strong><span class="category-badge">${escapeHtml(question.category || 'Ohne Kategorie')}</span></div><p class="question-stat-text">${escapeHtml(question.text)}</p><div class="question-stat-values"><span class="stat-pill correct">✓ ${stats.correct} richtig</span><span class="stat-pill wrong">✕ ${stats.wrong} falsch</span><span class="stat-pill accuracy">${accuracy}</span></div></article>`;
}

function renderWeakQuestions() {
  const weak = questions.filter(question => getPerformance(question).wrong > 0).sort((a, b) => getPerformance(b).wrong - getPerformance(a).wrong);
  weakQuestionsList.innerHTML = weak.length ? weak.map(createStatCard).join('') : '<div class="empty-stats">Noch keine falsch beantworteten Fragen.</div>';
}

function renderCategoryStats() {
  const data = {};
  questions.forEach(question => {
    const category = question.category || 'Ohne Kategorie';
    const stats = getPerformance(question);
    if (!data[category]) data[category] = { correct: 0, wrong: 0, count: 0 };
    data[category].correct += stats.correct;
    data[category].wrong += stats.wrong;
    data[category].count++;
  });
  categoryStatsList.innerHTML = Object.entries(data).map(([category, data]) => {
    const answered = data.correct + data.wrong;
    const accuracy = answered ? Math.round(data.correct / answered * 100) : 0;
    const level = accuracy < 50 ? 'low' : accuracy < 75 ? 'medium' : '';
    const text = answered ? `${data.correct}/${answered} richtig (${accuracy}%)` : `${data.count} Fragen, noch nicht beantwortet`;
    return `<div class="category-stat-row"><span class="category-stat-name">${escapeHtml(category)}</span><div class="progress-bar"><div class="progress-bar-fill ${level}" style="width:${accuracy}%"></div></div><span class="category-stat-percent">${text}</span></div>`;
  }).join('') || '<div class="empty-stats">Noch keine Fragen vorhanden.</div>';
}

function renderDetailedStats() {
  const category = statsFilterCategory.value;
  const filter = statsFilterPerformance.value;
  let visible = category ? questions.filter(question => question.category === category) : [...questions];
  if (filter === 'weak') visible = visible.filter(question => { const stats = getPerformance(question); return stats.wrong > stats.correct; });
  if (filter === 'good') visible = visible.filter(question => { const stats = getPerformance(question); return stats.answered > 0 && stats.correct >= stats.wrong; });
  visible.sort((a, b) => getPerformance(b).wrong - getPerformance(a).wrong);
  allQuestionsStats.innerHTML = visible.length ? visible.map(createStatCard).join('') : '<div class="empty-stats">Keine Fragen für diesen Filter vorhanden.</div>';
}

function showExamStart() {
  clearInterval(examTimerId);
  examDeadline = null;
  examStart.style.display = 'block';
  examActive.style.display = 'none';
  examEnd.style.display = 'none';
}

function formatTime(seconds) {
  const minutes = Math.floor(Math.max(0, seconds) / 60);
  const rest = Math.max(0, seconds) % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

function startExam() {
  examQueue = selectedQuestions(examCategoryFilter.value, examModeFilter.value);
  if (!examQueue.length) { alert('Für diese Auswahl gibt es keine Fragen.'); return; }
  examResults = [];
  examQuestionIndex = 0;
  examScore = 0;
  const minutes = Number(examDuration.value);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) {
    examDuration.reportValidity();
    return;
  }
  examDeadline = Date.now() + minutes * 60_000;
  examStart.style.display = 'none';
  examActive.style.display = 'block';
  examEnd.style.display = 'none';
  updateExamTimer();
  clearInterval(examTimerId);
  examTimerId = setInterval(updateExamTimer, 250);
  showExamQuestion();
}

function updateExamTimer() {
  if (examDeadline === null) return;
  const seconds = Math.max(0, Math.ceil((examDeadline - Date.now()) / 1000));
  const formatted = formatTime(seconds);
  if (examTimer.textContent !== formatted) examTimer.textContent = formatted;
  if (seconds === 0) finishExam('Zeit abgelaufen.');
}

function showExamQuestion() {
  const question = examQueue[examQuestionIndex];
  examProgress.textContent = `Frage ${examQuestionIndex + 1} von ${examQueue.length}`;
  examCategoryBadge.textContent = question.category || 'Ohne Kategorie';
  examQuestionText.textContent = question.text;
  showQuestionImage(examQuestionImage, question.image);
  examAnswers.innerHTML = '';
  examFeedback.className = 'quiz-feedback';
  examFeedback.textContent = '';
  examNextBtn.style.display = 'none';
  renderInteractiveAnswer(question, examAnswers, result => answerExamQuestion(question, result));
}

function answerExamQuestion(question, result) {
  updateExamTimer();
  if (examDeadline === null) return;
  examAnswers.querySelectorAll('button').forEach(button => { button.disabled = true; });
  const correct = isCorrectAnswer(question, result);
  if (correct) examScore++;
  examResults.push({ category: question.category || 'Ohne Kategorie', correct });
  trackAnswer(question, correct);
  examFeedback.textContent = 'Antwort gespeichert.';
  examFeedback.className = 'quiz-feedback show';
  examNextBtn.style.display = 'inline-block';
}

function nextExamQuestion() {
  updateExamTimer();
  if (examDeadline === null) return;
  examQuestionIndex++;
  if (examQuestionIndex >= examQueue.length) finishExam();
  else showExamQuestion();
}

function finishExam(reason = '') {
  if (examDeadline === null) return;
  clearInterval(examTimerId);
  examDeadline = null;
  examStart.style.display = 'none';
  examActive.style.display = 'none';
  examEnd.style.display = 'block';
  const unanswered = examQueue.length - examResults.length;
  examResult.textContent = [
    reason,
    `Ergebnis: ${examScore} von ${examQueue.length} Fragen richtig.`,
    unanswered ? `Unbeantwortet: ${unanswered}.` : ''
  ].filter(Boolean).join(' ');
  renderCategoryResult(examCategoryResult, examResults);
  renderStatistics();
}

function printExam() {
  const includeAnswers = examPrintAnswers?.checked;
  const selected = selectedQuestions(examCategoryFilter.value, examModeFilter.value);
  if (!selected.length) { alert('Für diese Auswahl gibt es keine Fragen.'); return; }
  const body = selected.map((question, index) => `<section><h3>${index + 1}. ${escapeHtml(question.text)}</h3>${question.image ? `<img src="${escapeHtml(question.image)}" alt="Fragebild">` : ''}<ol>${question.questionType === 'calculation' ? `<li>Rechenaufgabe: Trage dein Ergebnis ein.</li>` : question.answers.map(answer => `<li>${escapeHtml(answer)}</li>`).join('')}</ol>${includeAnswers ? `<p><strong>Lösung:</strong> ${question.questionType === 'calculation' ? `${question.correctValue}${question.answerUnit ? ` ${escapeHtml(question.answerUnit)}` : ''}` : escapeHtml(question.answers[question.correctIndex] || '')}</p>` : ''}</section>`).join('');
  const popup = window.open('', '_blank');
  if (!popup) { alert('Bitte erlaube Pop-ups, um die Prüfung zu drucken.'); return; }
  popup.document.write(`<!doctype html><html lang="de"><head><title>Prüfungssimulation</title><style>body{font-family:Arial,sans-serif;margin:28px;color:#111}section{break-inside:avoid;margin:0 0 28px}img{max-width:100%;max-height:300px}li{margin:7px 0}</style></head><body><h1>Prüfungssimulation</h1>${body}</body></html>`);
  popup.document.close();
  popup.opener = null;
  Promise.allSettled([...popup.document.images].map(image => image.decode())).then(() => {
    if (popup.closed) return;
    popup.focus();
    popup.print();
  });
}

function isAdmin() {
  return Number(currentProfile?.id) === ADMIN_PROFILE_ID;
}

async function syncLoginHistory() {
  if (!isAdmin() || loginHistorySync.disabled) return;
  const profile = currentProfile;
  loginHistorySync.disabled = loginHistoryExport.disabled = true;
  loginHistoryList.textContent = 'Anmeldungen werden geladen …';
  try {
    const rows = [];
    const size = 200;
    for (let offset = 0; currentProfile === profile; offset += size) {
      const page = await api(`app_login_history?select=profile_id,display_name,logged_in_at&order=logged_in_at.desc,session_id.desc&limit=${size}&offset=${offset}`);
      rows.push(...page);
      if (page.length < size) break;
    }
    if (currentProfile !== profile) return;
    loginEvents = rows;
    const profiles = new Map(rows.map(row => [row.profile_id, row.display_name]));
    const selected = loginHistoryProfile.value;
    loginHistoryProfile.innerHTML = '<option value="">Alle</option>' + [...profiles]
      .sort((a, b) => a[1].localeCompare(b[1], 'de'))
      .map(([id, name]) => `<option value="${id}">${escapeHtml(name)}</option>`).join('');
    loginHistoryProfile.value = profiles.has(Number(selected)) ? selected : '';
    renderLoginHistory();
  } catch (error) {
    if (currentProfile !== profile) return;
    console.error('Anmeldeverlauf konnte nicht geladen werden.', error);
    loginEvents = [];
    loginHistoryList.textContent = 'Der Anmeldeverlauf konnte nicht geladen werden.';
  } finally {
    if (currentProfile === profile) {
      loginHistorySync.disabled = loginHistoryExport.disabled = false;
    }
  }
}

function filteredLoginEvents() {
  if (!isAdmin()) return [];
  const profile = loginHistoryProfile.value;
  const from = loginHistoryFrom.value ? new Date(`${loginHistoryFrom.value}T00:00:00`) : null;
  const until = loginHistoryTo.value ? new Date(`${loginHistoryTo.value}T00:00:00`) : null;
  if (until) until.setDate(until.getDate() + 1);
  return loginEvents.filter(event => {
    const time = new Date(event.logged_in_at);
    return (!profile || String(event.profile_id) === profile) &&
      (!from || time >= from) && (!until || time < until);
  });
}

function renderLoginHistory() {
  if (!isAdmin()) return;
  const events = filteredLoginEvents();
  loginHistoryList.innerHTML = events.length ? events.map(event =>
    `<article class="question-card"><strong>${escapeHtml(event.display_name)}</strong><p class="muted-text">${new Date(event.logged_in_at).toLocaleString('de-DE')}</p></article>`
  ).join('') : '<div class="empty-stats">Keine Anmeldeereignisse für diesen Filter.</div>';
}

function exportLoginHistory() {
  if (!isAdmin()) return;
  const csvCell = value => {
    const text = String(value);
    const safeText = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text;
    return `"${safeText.replace(/"/g, '""')}"`;
  };
  const rows = filteredLoginEvents().map(event => [
    event.display_name, new Date(event.logged_in_at).toLocaleString('de-DE')
  ].map(csvCell).join(';'));
  const csv = ['Name;Zeitpunkt', ...rows].join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'anmeldeverlauf.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function init() {
  loadTheme();
  resetQuestionForm();
  showQuizStart();
  showExamStart();
  showLogin();
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  loginError.textContent = '';
  loginSubmit.disabled = true;
  try {
    session = await authRequest('token?grant_type=password', {
      email: loginEmail.value.trim(),
      password: loginPassword.value
    });
    const [profile] = await api(`profiles?select=id,display_name&auth_user_id=eq.${encodeURIComponent(session.user.id)}`);
    if (!profile) {
      session = null;
      loginError.textContent = 'Dein Konto ist noch keinem Profil der Lerngruppe zugeordnet.';
      return;
    }
    const loadedQuestions = await loadQuestions();
    currentProfile = profile;
    questions = loadedQuestions;
    await Promise.all([loadPersonalStats(), loadFavorites()]);
    extractCategories();
    renderCategoryFilters();
    renderCategorySuggestions();
    renderQuestionsList();
    renderStatistics();
    currentUserLabel.textContent = `Angemeldet: ${profile.display_name}`;
    btnLogins.hidden = loginHistorySection.hidden = !isAdmin();
    showSection('editor');
    hideLogin();
  } catch (error) {
    const hadSession = !!session;
    session = currentProfile = null;
    loginError.textContent = error.status === 400 || error.status === 401
      ? 'E-Mail oder Passwort ist ungültig.'
      : hadSession
        ? 'Die Daten der Lerngruppe konnten nicht geladen werden.'
        : 'Der Anmeldedienst ist momentan nicht erreichbar.';
    if (hadSession) console.error('Lerngruppendaten konnten nicht geladen werden.', error);
  } finally {
    loginPassword.value = '';
    loginSubmit.disabled = false;
  }
});

switchProfileBtn.addEventListener('click', async () => {
  const loggedOut = session;
  session = currentProfile = null;
  questions = [];
  loginEvents = [];
  personalStats = new Map();
  favoriteQuestionIds = new Set();
  btnLogins.hidden = loginHistorySection.hidden = true;
  loginHistorySync.disabled = loginHistoryExport.disabled = false;
  loginHistoryList.replaceChildren();
  questionsList.replaceChildren();
  quizAnswers.replaceChildren();
  examAnswers.replaceChildren();
  $('#app-status').textContent = '';
  currentUserLabel.textContent = 'Nicht angemeldet';
  resetQuestionForm();
  showQuizStart();
  showExamStart();
  showSection('editor');
  showLogin();
  if (loggedOut) {
    try { await authRequest('logout?scope=local', undefined, loggedOut.access_token); }
    catch (error) { console.warn('Die Sitzung konnte serverseitig nicht beendet werden.', error); }
  }
});

themeToggle.addEventListener('click', () => {
  const theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('examAppTheme', theme);
  $('.theme-icon').textContent = theme === 'dark' ? '☀️' : '🌙';
});

btnEditor.addEventListener('click', () => showSection('editor'));
btnQuiz.addEventListener('click', () => showSection('quiz'));
btnExam?.addEventListener('click', () => showSection('exam'));
btnLogins?.addEventListener('click', () => showSection('logins'));
btnStats.addEventListener('click', () => showSection('stats'));

questionImage.addEventListener('change', event => {
  const file = event.target.files?.[0];
  imagePreview.innerHTML = '';
  selectedImageFile = null;
  if (!file) return;
  if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
    alert('Bitte verwende eine Bilddatei unter 10 MB.');
    questionImage.value = '';
    return;
  }
  selectedImageFile = file;
  const reader = new FileReader();
  reader.onload = loadEvent => {
    if (selectedImageFile !== file) return;
    const image = document.createElement('img');
    image.src = loadEvent.target.result;
    image.alt = 'Bildvorschau';
    imagePreview.appendChild(image);
  };
  reader.readAsDataURL(file);
});

addAnswerBtn.addEventListener('click', () => {
  addAnswerRow(answersContainer.querySelectorAll('.answer-row').length);
  updateRemoveButtons();
});

answersContainer.addEventListener('click', event => {
  if (!event.target.classList.contains('remove-answer')) return;
  if (answersContainer.querySelectorAll('.answer-row').length <= 2) return;
  event.target.closest('.answer-row').remove();
  reindexAnswers();
  updateRemoveButtons();
});

questionType.addEventListener('change', updateQuestionType);
clearFormBtn.addEventListener('click', resetQuestionForm);

questionForm.addEventListener('submit', async event => {
  event.preventDefault();
  const profile = currentProfile;
  if (!profile) return;
  questionError.textContent = '';
  const text = questionText.value.trim();
  if (!text) {
    questionError.textContent = 'Gib eine Frage ein.';
    return;
  }

  const category = questionCategory.value.trim() || null;
  const calculation = questionType.value === 'calculation';
  const question = { text, category, questionType: questionType.value, answers: [], correctIndex: 0 };
  if (calculation) {
    question.correctValue = parseDecimal(correctValueInput.value);
    question.tolerance = parseDecimal(toleranceInput.value);
    question.answerUnit = unitInput.value.trim();
    question.solutionPath = solutionInput.value.trim();
    if (question.correctValue === null || question.tolerance === null || question.tolerance < 0) {
      questionError.textContent = 'Gib ein gültiges Ergebnis und eine Abweichung ab 0 ein.';
      return;
    }
  } else {
    const rows = [...answersContainer.querySelectorAll('.answer-row')];
    question.answers = rows.map(row => row.querySelector('.answer-input').value.trim());
    question.correctIndex = rows.findIndex(row => row.querySelector('input[type="radio"]').checked);
    if (question.answers.length < 2 || question.answers.some(answer => !answer) || question.correctIndex < 0) {
      questionError.textContent = 'Fülle mindestens zwei Antworten aus und markiere die richtige.';
      return;
    }
  }

  const button = questionForm.querySelector('button[type="submit"]');
  button.disabled = switchProfileBtn.disabled = clearFormBtn.disabled = true;
  button.textContent = selectedImageFile ? 'Bild wird hochgeladen …' : 'Wird gespeichert …';
  try {
    question.image = selectedImageFile ? await uploadImageToStorage(selectedImageFile) : null;
    let saved;
    try {
      saved = await saveQuestion(question);
    } catch (error) {
      if (question.image && error.status >= 400 && error.status < 500) {
        await removeUploadedImage(question.image).catch(console.error);
      }
      throw error;
    }
    questions.unshift(normalizeQuestion(saved));
    extractCategories();
    renderCategoryFilters();
    renderCategorySuggestions();
    renderQuestionsList();
    resetQuestionForm();
  } catch (error) {
    console.error(error);
    questionError.textContent = 'Die Frage konnte nicht gespeichert werden. Deine Eingaben bleiben im Formular.';
  } finally {
    button.disabled = switchProfileBtn.disabled = clearFormBtn.disabled = false;
    button.textContent = 'Frage speichern';
  }
});

filterCategory.addEventListener('change', renderQuestionsList);
startQuizBtn.addEventListener('click', startQuiz);
restartQuizBtn.addEventListener('click', startQuiz);
quitQuizBtn.addEventListener('click', showQuizStart);
nextQuestionBtn.addEventListener('click', nextQuestion);
statsFilterCategory.addEventListener('change', renderDetailedStats);
statsFilterPerformance.addEventListener('change', renderDetailedStats);
resetStatsBtn.addEventListener('click', async () => {
  if (!currentProfile || !confirm('Möchtest du wirklich nur deine persönliche Statistik zurücksetzen?')) return;
  try { await resetPersonalStats(); renderStatistics(); } catch (error) { console.error(error); alert('Die Statistik konnte nicht zurückgesetzt werden.'); }
});
startExamBtn?.addEventListener('click', startExam);
restartExamBtn?.addEventListener('click', startExam);
quitExamBtn?.addEventListener('click', () => finishExam('Prüfung vorzeitig beendet.'));
examNextBtn?.addEventListener('click', nextExamQuestion);
examPrintBtn?.addEventListener('click', printExam);
loginHistoryProfile?.addEventListener('change', renderLoginHistory);
loginHistoryFrom?.addEventListener('change', renderLoginHistory);
loginHistoryTo?.addEventListener('change', renderLoginHistory);
loginHistorySync?.addEventListener('click', syncLoginHistory);
loginHistoryExport?.addEventListener('click', exportLoginHistory);

init();

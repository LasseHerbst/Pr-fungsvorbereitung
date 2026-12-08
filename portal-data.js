'use strict';

const examAreas = {
  ap1: { label: 'Komplexe Arbeitsaufgabe', part: 'AP1' },
  design: { label: 'Systementwurf', part: 'AP2', minutes: 105, weight: 20 },
  analysis: { label: 'Funktions- und Systemanalyse', part: 'AP2', minutes: 105, weight: 20 },
  wiso: { label: 'Wirtschafts- und Sozialkunde', part: 'AP2', minutes: 60, weight: 10 },
  work: { label: 'Arbeitsauftrag', part: 'AP2', weight: 50 }
};

const examTopics = [
  'Antriebstechnik', 'Motoren', 'Frequenzumrichter', 'Geber', 'SPS/TIA', 'Logik', 'GRAFCET', 'Diagnose',
  'Messtechnik', 'Schutzmaßnahmen', 'Sensorik/Aktorik', 'Regelungstechnik', 'Bussysteme/PROFINET',
  'Schaltplanlesen', 'Fehlersuche', 'Ausbildung und Arbeitsrecht', 'Tarif und Mitbestimmung', 'Sozialversicherung',
  'Planung', 'Durchführung', 'Prüfen und Messen', 'Dokumentation', 'Fachgespräch'
];

const questionTypes = { multiple_choice: 'Auswahl', calculation: 'Rechnen', open: 'Offene Aufgabe' };
const reviewLabels = {
  official: 'Offiziell abgeglichen',
  checked: 'Fachlich hergeleitet und gegengeprüft',
  pending: 'Offen'
};
const isVerified = review => review === 'official' || review === 'checked';
const attachmentPaths = metadata => uniqueValues([...(metadata.groupImages || []), ...(metadata.images || [])]);
const optionKey = (keys, index) => keys?.[index] ?? String.fromCharCode(65 + index);
/** The chosen index is always the data index and is never renumbered for display. */
function choiceDisplay(question, index) {
  const answer = question.answers[index] || '';
  const metadata = question.metadata || {};
  const key = metadata.optionKeys?.[index];
  if (!metadata.setKey || !key) return answer;
  const hasQuestionImage = Array.isArray(metadata.images) && metadata.images.length > 0;
  if (hasQuestionImage && (metadata.choiceDisplay === 'image_labels'
      || /^(?:Antwort|Auswahl|Option)\s+(?:[1-9]|[A-E])$/i.test(answer.trim()) && answer.trim().at(-1).toUpperCase() === key)) return key;
  return answer.trim() === key ? answer : key + '. ' + answer;
}

const allowedInPractice = question => question.metadata.review !== 'pending'
  && (!question.metadata.setKey || isVerified(question.metadata.review));
const uniqueValues = items => [...new Set(items)];
const validYear = value => Number.isInteger(value) && value >= 1990 && value <= 2100;
const positive = value => Number.isFinite(value) && value > 0;
const textValue = value => typeof value === 'string' && value.trim().length > 0;
const textList = values => Array.isArray(values) && values.every(textValue);
const safeKey = value => typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,99}$/.test(value);
const privateImage = value => typeof value === 'string' && /^import\/[a-f0-9]{64}\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/.test(value);
const sha256Pattern = /^[a-f0-9]{64}$/;
const assignedArea = value => Object.hasOwn(examAreas, value);
const termKey = metadata => metadata.year && metadata.term ? metadata.year + ' · ' + metadata.term : '';
function solutionText(question) {
  let answer = '';
  if (question.questionType === 'calculation' && question.correctValue !== null) {
    answer = question.correctValue + (question.answerUnit ? ' ' + question.answerUnit : '');
  } else if (question.questionType === 'multiple_choice') {
    answer = question.answers[question.correctIndex] || '';
  }
  return [answer, question.solutionPath].filter(Boolean).join('\n\n');
}

function getQuestionGroup(question) {
  const { group, setKey } = question.metadata;
  return group ? JSON.stringify([setKey, question.metadata.area, question.metadata.variant, group]) : String(question.id);
}

function sampleQuestionGroups(eligible, matched, count, excludeCalculations) {
  const byGroup = new Map();
  for (const question of eligible) {
    const key = getQuestionGroup(question);
    if (!byGroup.has(key)) byGroup.set(key, []);
    byGroup.get(key).push(question);
  }
  const groups = shuffle(uniqueValues(matched.map(getQuestionGroup))).map(key => byGroup.get(key))
    .filter(group => !excludeCalculations || group.every(question => question.questionType !== 'calculation'));
  return groups.flatMap(group => [...group].sort((a, b) => (a.metadata.order ?? 0) - (b.metadata.order ?? 0)))
    .filter((_question, index, list) => index < count || (count > 0 && getQuestionGroup(list[count - 1]) === getQuestionGroup(list[index])));
}

function sectionQuestions(set, section, bank, choices) {
  const available = bank.filter(question => question.metadata.setKey === set.key && question.metadata.area === section.area);
  return section.blocks.flatMap(block => available
    .filter(question => question.metadata.block === block.key
      && (!question.metadata.variant || choices[block.key] === question.metadata.variant))
    .sort((a, b) => a.metadata.order - b.metadata.order));
}

function sectionCoverage(set, section, bank, choices = {}) {
  const associated = bank.filter(question => question.metadata.setKey === set.key && question.metadata.area === section.area);
  const issues = new Set();
  let expected = 0;
  let verified = 0;
  let pending = 0;
  let missing = 0;

  if (!section.confirmed || !textValue(section.reference)) issues.add('Prüfungsregeln noch nicht bestätigt');
  if (associated.some(question => !section.blocks.some(block => block.key === question.metadata.block))) {
    issues.add('Aufgaben ohne passenden Prüfungsblock');
  }

  for (const block of section.blocks) {
    const rows = associated.filter(question => question.metadata.block === block.key);
    const variants = block.variants?.length ? block.variants : [''];
    if (rows.some(question => !variants.includes(question.metadata.variant || ''))) issues.add('Unbekannte Projektvariante');
    const chosen = Object.hasOwn(choices, block.key) ? choices[block.key] : null;
    const scopedVariants = chosen && variants.includes(chosen) ? [chosen] : variants;
    for (const variant of scopedVariants) {
      const tasks = rows.filter(question => (question.metadata.variant || '') === variant);
      const scored = tasks.filter(allowedInPractice);
      const droppable = tasks.filter(question => question.metadata.droppable);
      const positions = uniqueValues(tasks.map(question => question.metadata.order)).length;
      expected += block.expected;
      verified += scored.length;
      pending += tasks.length - scored.length;
      missing += Math.max(0, block.expected - tasks.length);
      if (tasks.length > block.expected || positions !== tasks.length) issues.add('Aufgabenzahl oder Reihenfolge prüfen');
      if (tasks.length === block.expected && scored.length === tasks.length && block.drop
          && (droppable.length < block.drop || droppable.some(task => task.metadata.points !== droppable[0].metadata.points))) {
        issues.add('Abwahlregeln prüfen');
      }
    }
  }

  return { expected, verified, pending, missing, issues: [...issues], ready: issues.size === 0 && !pending && !missing };
}

function importIdentity(setKey, row) {
  return JSON.stringify([setKey, row.area, row.variant || '', row.number]);
}

function validateImport(data, existingSets, existingQuestions) {
  const issues = [];
  const duplicates = [];
  const error = (label, message) => issues.push(label + ' · ' + message);
  if (!data || typeof data !== 'object' || !Array.isArray(data.questions)) {
    return { issues: ['Erwartet werden ein Prüfungsdatensatz und eine Aufgabenliste.'], duplicates, rows: [] };
  }
  const { set, questions: incoming } = data;
  if (!set || !safeKey(set.key) || !validYear(set.year) || !textValue(set.term) || !textValue(set.title)
      || !['AP1', 'AP2'].includes(set.part) || !Array.isArray(set.files) || !set.files.length
      || !Array.isArray(set.sections) || !set.sections.length) {
    return { issues: ['Satz-ID, Jahr, Termin, Titel, Prüfungsteil, PDF-Dateien und Prüfungsbereiche sind Pflicht.'], duplicates, rows: [] };
  }
  const existing = existingSets.find(item => item.key === set.key);
  if (existing && (existing.year !== set.year || existing.term !== set.term || existing.part !== set.part)) {
    error(set.key, 'Satz-ID gehört bereits zu einem anderen Termin oder Prüfungsteil.');
  }

  const fileNames = new Set();
  const fileHashes = new Set();
  for (const file of set.files) {
    if (!file || !textValue(file.name) || !/\.pdf$/i.test(file.name) || !sha256Pattern.test(file.sha256)
        || !Number.isInteger(file.pages) || file.pages < 1) {
      error(set.key, 'Jede PDF braucht Dateiname, Seitenzahl und SHA-256.');
      continue;
    }
    const match = existingSets.find(item => item.key !== set.key && item.files.some(previous => previous.sha256 === file.sha256));
    const previous = existing?.files.find(item => item.name === file.name);
    if (previous && (previous.sha256 !== file.sha256 || previous.pages !== file.pages)) {
      error(file.name, 'Derselbe Dateiname bezeichnet im vorhandenen Satz bereits eine andere PDF.');
    }
    if (fileNames.has(file.name)) error(file.name, 'Dateiname mehrfach vergeben.');
    if (fileHashes.has(file.sha256) || match) duplicates.push('PDF ' + file.name + (match ? ' · bereits in ' + match.title : ''));
    fileNames.add(file.name);
    fileHashes.add(file.sha256);
  }

  const validSections = new Map();
  for (const section of set.sections) {
    if (!section || !assignedArea(section.area) || examAreas[section.area].part !== set.part || validSections.has(section.area)
        || !Number.isInteger(section.minutes) || section.minutes < 1 || section.minutes > 480
        || !Array.isArray(section.blocks) || !section.blocks.length) {
      error(set.key, 'Prüfungsbereich, Zeit oder Aufgabenblöcke sind ungültig.');
      continue;
    }
    if (section.confirmed === true && (!textValue(section.reference) || !textList(section.aids))) {
      error(section.area, 'Bestätigte Jahrgangsregeln brauchen eine Fundstelle und eine Hilfsmittelliste.');
    }
    const blockKeys = new Set();
    for (const block of section.blocks) {
      if (!block || !safeKey(block.key) || blockKeys.has(block.key) || !Number.isInteger(block.expected) || block.expected < 1
          || !Number.isInteger(block.drop) || block.drop < 0 || block.drop >= block.expected || !positive(block.points)
          || (block.defaultDrop !== undefined && block.defaultDrop !== 'last')
          || (block.variants !== undefined && (!Array.isArray(block.variants) || !block.variants.every(safeKey)
            || uniqueValues(block.variants).length !== block.variants.length))) {
        error(section.area, 'Aufgabenblock, Abwahl, Varianten oder Blockpunkte sind ungültig.');
      } else {
        blockKeys.add(block.key);
      }
    }
    validSections.set(section.area, section);
  }

  const known = new Map(existingQuestions.filter(item => item.metadata.setKey).map(item =>
    [importIdentity(item.metadata.setKey, item.metadata), item.metadata.review]));
  const seen = new Set();
  const rows = [];
  const groupData = new Map();
  for (const row of incoming) {
    const file = set.files.find(item => item && item.name === row?.file);
    if (!row || typeof row !== 'object' || !file || !Number.isInteger(row.page) || row.page < 1 || row.page > file.pages
        || !textValue(row.number) || !textValue(row.text) || !textList(row.topics) || !row.topics.length
        || !Object.hasOwn(questionTypes, row.type) || (row.review !== 'pending' && !positive(row.points)) || !Number.isInteger(row.order) || row.order < 1
        || (row.tags !== undefined && !textList(row.tags)) || [row.images, row.groupImages].some(images => images !== undefined
          && (!Array.isArray(images) || !images.every(privateImage)))) {
      error(row?.number || 'Aufgabe', 'Pflichtfeld, Quelle, Typ, Punkte, Themen, Reihenfolge oder Bildpfad ungültig.');
      continue;
    }
    const label = row.file + ', S. ' + row.page + ', Nr. ' + row.number;
    const block = validSections.get(row.area)?.blocks.find(item => item?.key === row.block);
    if (!block || (block.variants?.length ? !block.variants.includes(row.variant) : !!row.variant)) {
      error(label, 'Prüfungsblock oder Projektvariante fehlt.');
    }
    const key = importIdentity(set.key, row);
    if (seen.has(key) || (known.has(key) && !(row.resolvePending === true && known.get(key) === 'pending' && isVerified(row.review)))) {
      duplicates.push(label);
      continue;
    }
    seen.add(key);
    if (row.area === 'work' && !['pal', 'company'].includes(row.practiceVariant)) error(label, 'Praxisvariante fehlt.');
    if (row.group && !safeKey(row.group)) error(label, 'Ungültige Kennung der gemeinsamen Ausgangslage.');
    if (row.group) {
      const groupKey = JSON.stringify([row.area, row.variant || '', row.group]);
      const shared = JSON.stringify([row.context ?? '', row.groupImages ?? []]);
      if (groupData.has(groupKey) && groupData.get(groupKey) !== shared) error(label, 'Gemeinsame Ausgangslage oder Anlagen unterscheiden sich.');
      groupData.set(groupKey, shared);
    }
    if (row.review === 'pending') {
      if (!textValue(row.issue)) error(label, 'Grund für die offene Prüfung fehlt.');
    } else {
      if (!isVerified(row.review) || !textValue(row.explanation) || !textValue(row.reviewReference)) {
        error(label, 'Lösungsstatus, Begründung und Nachweis fehlen.');
      }
      if (row.type === 'multiple_choice' && (!textList(row.options) || row.options.length < 2
          || !Number.isInteger(row.correctIndex) || row.correctIndex < 0 || row.correctIndex >= row.options.length
          || (row.optionKeys !== undefined && (!textList(row.optionKeys) || row.optionKeys.length !== row.options.length
            || uniqueValues(row.optionKeys).length !== row.optionKeys.length))
          || (row.review === 'official' && (row.correctKey ?? row.correctLetter) !== optionKey(row.optionKeys, row.correctIndex)))) {
        error(label, 'Antwortreihenfolge und Antwortschlüssel stimmen nicht überein.');
      }
      if (row.type === 'calculation' && (!Number.isFinite(row.value) || !Number.isFinite(row.tolerance) || row.tolerance < 0
          || typeof row.unit !== 'string')) error(label, 'Ergebnis, Einheit oder Toleranz ungültig.');
    }
    rows.push(row);
  }
  const orderKeys = new Set(existingQuestions.filter(item => item.metadata.setKey === set.key)
    .map(item => item.metadata).filter(item => !rows.some(row => importIdentity(set.key, row) === importIdentity(set.key, item)))
    .map(item => JSON.stringify([item.area, item.block, item.variant || '', item.order])));
  for (const row of rows) {
    const orderKey = JSON.stringify([row.area, row.block, row.variant || '', row.order]);
    if (orderKeys.has(orderKey)) error(row.number, 'Reihenfolge im selben Aufgabenblock doppelt vergeben.');
    orderKeys.add(orderKey);
    for (const path of attachmentPaths(row)) {
      if (!fileHashes.has(path.split('/')[1])) error(row.number, 'Bildpfad gehört zu keiner PDF im Satz.');
    }
  }
  const updatesRules = !!existing && (
    (set.complete === true && existing.complete !== true)
    || set.sections.some(section => section?.confirmed === true
      && existing.sections.some(previous => previous.area === section.area && previous.confirmed !== true))
  );
  return { issues, duplicates, rows, set, updatesRules };
}

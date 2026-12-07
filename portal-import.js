'use strict';

function prepareImportImages(preview) {
  const localFiles = [...$('#import-images').files];
  const pending = new Map();
  for (const row of preview.rows) {
    for (const path of attachmentPaths(row)) {
      const file = localFiles.find(item => item.name === path.replaceAll('/', '__'));
      if (file) {
        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
          preview.issues.push(file.name + ' · Bildtyp ungültig oder größer als 10 MB.');
        } else {
          pending.set(path, file);
        }
      }
    }
  }
  return pending;
}

function renderImportPreview() {
  const { rows, issues, duplicates, set, updatesRules } = importPreview;
  const counts = Object.keys(reviewLabels).map(status => reviewLabels[status] + ': ' + rows.filter(row => row.review === status).length);
  $('#import-status').textContent = [set?.title, rows.length + ' Aufgaben zur Übernahme',
    updatesRules ? 'Prüfungsregeln werden aktualisiert' : '', ...counts, 'Duplikate: ' + duplicates.length].filter(Boolean).join(' · ');
  $('#import-results').innerHTML = [
    issues.length ? `<h3>Import blockiert</h3><ul>${issues.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : '',
    duplicates.length ? `<details><summary>Übersprungene Duplikate</summary><ul>${duplicates.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul></details>` : '',
    ...rows.map((row, index) => `<details class="question-card"><summary>${escapeHtml(row.number)} · ${escapeHtml(examAreas[row.area]?.label || row.area)} · ${escapeHtml(reviewLabels[row.review] || 'Status fehlt')}</summary>
      <p>${escapeHtml(row.file)} · S. ${row.page} · ${escapeHtml(row.topics.join(', '))} · ${row.points ?? '—'} Punkte</p>
      ${row.context ? `<p class="exam-context">${escapeHtml(row.context)}</p>` : ''}<p>${escapeHtml(row.text)}</p>
      ${row.options?.length && Array.isArray(row.options) ? `<ol type="A">${row.options.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ol>` : ''}
      <p>${escapeHtml(attachmentPaths(row).join(', '))}</p>
      <div class="import-images" data-import-row="${index}"></div>
      <p>${escapeHtml(row.review === 'pending' ? row.issue : [Number.isFinite(row.value) ? row.value + ' ' + (row.unit || '') : row.correctKey ?? row.correctLetter, row.explanation, row.reviewReference].filter(Boolean).join(' · '))}</p></details>`)
  ].join('');
  const preview = importPreview;
  for (const panel of document.querySelectorAll('[data-import-row]')) {
    const details = panel.closest('details');
    details.addEventListener('toggle', () => {
      if (!details.open || panel.dataset.loaded || preview !== importPreview) return;
      panel.dataset.loaded = 'true';
      for (const path of attachmentPaths(rows[Number(panel.dataset.importRow)])) {
        const file = preview.assets.get(path);
        if (!file) continue;
        if (!preview.imageUrls.has(path)) preview.imageUrls.set(path, URL.createObjectURL(file));
        const image = document.createElement('img');
        image.alt = 'Importierte Anlage';
        image.src = preview.imageUrls.get(path);
        panel.append(image);
        enableImageZoom([image]);
      }
    });
  }
  $('#import-save').disabled = !!issues.length || (!rows.length && !updatesRules) || !isAdmin();
}

function disposeImportPreview() {
  for (const url of importPreview?.imageUrls?.values() || []) URL.revokeObjectURL(url);
  importPreview = null;
}

async function previewImport() {
  const file = $('#import-file').files[0];
  if (!file || !isAdmin()) {
    $('#import-status').textContent = 'Wähle die aufbereitete JSON-Datei aus.';
    return;
  }
  const profile = currentProfile;
  try {
    const data = JSON.parse(await file.text());
    if (currentProfile !== profile || $('#import-file').files[0] !== file) return;
    disposeImportPreview();
    importPreview = validateImport(data, originalSets, questions);
    importPreview.assets = prepareImportImages(importPreview);
    importPreview.imageUrls = new Map();
    renderImportPreview();
  } catch {
    disposeImportPreview();
    $('#import-save').disabled = true;
    $('#import-status').textContent = 'Die Datei konnte nicht als strukturierter Prüfungssatz gelesen werden.';
    $('#import-results').replaceChildren();
  }
}

async function importAsset(path, file) {
  const headers = await authHeaders();
  const url = SUPABASE_URL + '/storage/v1/object/exam-originals/' + path;
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': file.type, 'x-upsert': 'false' },
    body: file
  });
  if (!response.ok) {
    const existing = await fetch(SUPABASE_URL + '/storage/v1/object/authenticated/exam-originals/' + path,
      { headers, cache: 'no-store' });
    if (!existing.ok) throw new Error('Anlage konnte nicht hochgeladen werden: ' + path);
    const digest = async buffer => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)));
    const [existingBytes, proposedBytes] = await Promise.all([existing.arrayBuffer(), file.arrayBuffer()]);
    if (String(await digest(existingBytes)) !== String(await digest(proposedBytes))) {
      throw new Error('Eine andere Anlage verwendet bereits den Pfad: ' + path);
    }
  }
}

async function saveImport() {
  if (!importPreview || importPreview.issues.length || (!importPreview.rows.length && !importPreview.updatesRules) || !isAdmin() || $('#import-save').disabled) return;
  const preview = importPreview;
  const inputs = ['#switch-profile', '#import-preview', '#import-file', '#import-images'].map($);
  for (const control of inputs) control.disabled = true;
  $('#import-save').disabled = true;
  try {
    const secured = await api('rpc/exam_import_storage_ready', { method: 'POST', body: '{}' });
    if (secured !== true) throw new Error('Der private Import-Bucket fehlt oder ist öffentlich.');
    let uploaded = 0;
    for (const [path, file] of preview.assets) {
      $('#import-status').textContent = 'Anlagen werden geprüft und hochgeladen · ' + uploaded + '/' + preview.assets.size;
      await importAsset(path, file);
      uploaded++;
    }
    $('#import-status').textContent = 'Aufgaben und Prüfungsregeln werden gespeichert …';
    const result = await api('rpc/import_exam_package', {
      method: 'POST', body: JSON.stringify({ definition: preview.set, items: preview.rows })
    });
    questions = await loadQuestions();
    await portalSignIn();
    extractCategories();
    renderCategoryFilters();
    renderCategorySuggestions();
    renderQuestionsList();
    $('#import-status').textContent = result + ' Aufgaben gespeichert · ' + preview.duplicates.length + ' Duplikate übersprungen.'
      + (preview.updatesRules ? ' Prüfungsregeln wurden aktualisiert.' : '');
    disposeImportPreview();
    $('#import-results').replaceChildren();
  } catch (error) {
    $('#import-status').textContent = error.message || 'Import fehlgeschlagen.';
    $('#import-save').disabled = false;
  } finally {
    for (const control of inputs) control.disabled = false;
  }
}

for (const id of ['import-file', 'import-images']) $('#' + id).onchange = () => {
  disposeImportPreview();
  $('#import-save').disabled = true;
  $('#import-status').textContent = '';
  $('#import-results').replaceChildren();
};
$('#import-preview').onclick = previewImport;
$('#import-save').onclick = saveImport;

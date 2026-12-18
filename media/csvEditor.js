(function () {
  'use strict';

  const vscode = acquireVsCodeApi();
  const savedWebviewState = vscode.getState() || {};

  let state = {
    headers: [],
    rows: [],
    isOdooAccess: false,
    moduleName: '',
    columnDocs: {},
  };

  let colWidths = savedWebviewState.colWidths || {};
  let activeRow = 0;
  let activeCol = 0;
  let activeInput = null;
  let acItems = [];
  let acSelectedIndex = -1; // -1 = none explicitly highlighted yet
  let lastAcSignature = '';
  let reqCounter = 0;
  let latestReqId = 0;
  let blurTimer = null;

  const tableEl = document.getElementById('csv-table');
  const thead = document.getElementById('csv-thead');
  const tbody = document.getElementById('csv-tbody');
  const popup = document.getElementById('ac-popup');
  const titleBadge = document.getElementById('title-badge');
  const modulePill = document.getElementById('module-pill');

  const DEFAULT_COL_WIDTHS = {
    id: 230,
    name: 240,
    model_id: 170,
    'model_id:id': 190,
    'group_id/id': 190,
    operation: 100,
    domain: 260,
  };

  function getColumnWidth(header) {
    if (typeof colWidths[header] === 'number' && colWidths[header] >= 56) {
      return colWidths[header];
    }
    return DEFAULT_COL_WIDTHS[header] || 160;
  }

  function saveColWidths() {
    vscode.setState({ colWidths });
  }

  function getRowValuesObj(rowArr) {
    const obj = {};
    state.headers.forEach((h, idx) => {
      obj[h] = rowArr[idx] || '';
    });
    return obj;
  }

  function getExistingRowsObjs() {
    return state.rows.map(getRowValuesObj);
  }

  function colClass(header) {
    if (header === 'id') return 'col-id';
    if (header === 'name') return 'col-name';
    if (header === 'model_id' || header === 'model_id:id') return 'col-model';
    if (header === 'group_id/id') return 'col-group';
    if (header === 'operation') return 'col-op';
    if (header === 'domain') return 'col-domain';
    return '';
  }

  function commitEdit() {
    vscode.postMessage({
      type: 'edit',
      headers: state.headers,
      rows: state.rows,
    });
  }

  function hidePopup() {
    popup.hidden = true;
    acItems = [];
    acSelectedIndex = -1;
    lastAcSignature = '';
  }

  function positionPopup(inputEl) {
    if (!inputEl) return;
    const rect = inputEl.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    popup.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 380))}px`;
    if (spaceBelow >= 180 || spaceBelow >= rect.top) {
      popup.style.top = `${rect.bottom + 2}px`;
      popup.style.bottom = 'auto';
    } else {
      popup.style.bottom = `${window.innerHeight - rect.top + 2}px`;
      popup.style.top = 'auto';
    }
  }

  function renderPopup() {
    if (!activeInput || acItems.length === 0) {
      hidePopup();
      return;
    }

    const signature = `${acSelectedIndex}|` + acItems.map((it) => it.value).join('\u0001');
    if (!popup.hidden && signature === lastAcSignature) {
      positionPopup(activeInput);
      return;
    }
    lastAcSignature = signature;

    popup.innerHTML = '';
    acItems.forEach((item, idx) => {
      const row = document.createElement('div');
      row.className = 'ac-item' + (idx === acSelectedIndex ? ' active' : '');

      const top = document.createElement('div');
      top.className = 'ac-top';

      const val = document.createElement('span');
      val.className = 'ac-value';
      val.textContent = item.value;

      const badge = document.createElement('span');
      badge.className =
        'ac-badge ' +
        (item.tier === 0 ? 'tier-module' : item.tier === 1 ? 'tier-workspace' : '');
      badge.textContent = item.badge || '';

      top.appendChild(val);
      top.appendChild(badge);
      row.appendChild(top);

      if (item.description) {
        const desc = document.createElement('div');
        desc.className = 'ac-desc';
        desc.textContent = item.description;
        row.appendChild(desc);
      }

      row.addEventListener('mousedown', (e) => {
        e.preventDefault(); // Keep focus inside input cleanly
        applySuggestion(idx);
      });

      popup.appendChild(row);
    });

    popup.hidden = false;
    positionPopup(activeInput);

    if (acSelectedIndex >= 0) {
      const activeEl = popup.children[acSelectedIndex];
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }

  function requestSuggestions(inputEl, rowIdx, colIdx, preselectFirst) {
    if (!inputEl) return;
    const colName = state.headers[colIdx];
    if (!colName) {
      hidePopup();
      return;
    }

    const reqId = ++reqCounter;
    latestReqId = reqId;
    const rowArr = state.rows[rowIdx] || [];
    const caret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : inputEl.value.length;
    const query = inputEl.value.slice(0, caret);
    vscode.postMessage({
      type: 'requestSuggestions',
      requestId: reqId,
      columnName: colName,
      query,
      rowValues: getRowValuesObj(rowArr),
      existingRows: getExistingRowsObjs(),
      preselectFirst: Boolean(preselectFirst),
    });
  }

  function applySuggestion(idx) {
    if (!activeInput || idx < 0 || idx >= acItems.length) return;
    const chosen = acItems[idx].value;
    state.rows[activeRow][activeCol] = chosen;
    activeInput.value = chosen;
    hidePopup();
    commitEdit();
  }

  function focusCell(rowIdx, colIdx, selStart, selEnd) {
    if (rowIdx < 0 || rowIdx >= state.rows.length) return;
    if (colIdx < 0 || colIdx >= state.headers.length) return;
    const selector = `input.cell-input[data-row="${rowIdx}"][data-col="${colIdx}"]`;
    const el = tbody.querySelector(selector);
    if (el) {
      el.focus();
      const start = typeof selStart === 'number' ? Math.min(selStart, el.value.length) : el.value.length;
      const end = typeof selEnd === 'number' ? Math.min(selEnd, el.value.length) : el.value.length;
      el.setSelectionRange(start, end);
    }
  }

  function addEmptyRow(focusCol = 0) {
    const empty = state.headers.map(() => '');
    state.rows.push(empty);
    const newRowIdx = state.rows.length - 1;
    renderTable();
    commitEdit();
    focusCell(newRowIdx, focusCol);
  }

  function deleteSelectedRow() {
    if (state.rows.length === 0) return;
    const idx = Math.max(0, Math.min(activeRow, state.rows.length - 1));
    state.rows.splice(idx, 1);
    if (state.rows.length === 0) {
      state.rows.push(state.headers.map(() => ''));
    }
    activeRow = Math.max(0, Math.min(idx, state.rows.length - 1));
    hidePopup();
    renderTable();
    commitEdit();
    focusCell(activeRow, activeCol);
  }

  function updateSelectedRowHighlight() {
    tbody.querySelectorAll('tr').forEach((tr, idx) => {
      tr.classList.toggle('selected-row', idx === activeRow);
    });
  }

  function renderTable() {
    titleBadge.textContent = state.isOdooAccess ? 'Odoo 20 · ir.access.csv' : 'CSV Table';
    if (state.moduleName) {
      modulePill.textContent = `module: ${state.moduleName}`;
      modulePill.hidden = false;
    } else {
      modulePill.hidden = true;
    }

    // Handle completely empty CSV file
    if (state.headers.length === 0) {
      thead.innerHTML = '';
      tbody.innerHTML = '';
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.style.padding = '16px';
      const btn = document.createElement('button');
      btn.className = 'btn primary';
      btn.textContent = 'Initialiser ir.access.csv (Odoo 20)';
      btn.addEventListener('click', () => {
        state.headers = ['id', 'name', 'model_id', 'group_id/id', 'operation', 'domain'];
        state.rows = [['', '', '', '', 'crud', '']];
        state.isOdooAccess = true;
        renderTable();
        commitEdit();
        focusCell(0, 0);
      });
      td.appendChild(btn);
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    // Colgroup for explicit resizable column widths
    const oldColGroup = tableEl.querySelector('colgroup');
    if (oldColGroup) oldColGroup.remove();

    const colGroup = document.createElement('colgroup');
    const numCol = document.createElement('col');
    numCol.style.width = '38px';
    colGroup.appendChild(numCol);

    const colEls = state.headers.map((h) => {
      const col = document.createElement('col');
      const w = getColumnWidth(h);
      colWidths[h] = w;
      col.style.width = `${w}px`;
      colGroup.appendChild(col);
      return col;
    });
    tableEl.insertBefore(colGroup, thead);

    // Header
    thead.innerHTML = '';
    const headRow = document.createElement('tr');
    const numTh = document.createElement('th');
    numTh.className = 'col-num';
    numTh.textContent = '';
    headRow.appendChild(numTh);

    state.headers.forEach((h, cIdx) => {
      const th = document.createElement('th');
      if (state.columnDocs[h]) {
        th.title = state.columnDocs[h];
      }

      const labelSpan = document.createElement('span');
      labelSpan.className = 'col-header-label';
      labelSpan.textContent = h;
      th.appendChild(labelSpan);

      const resizer = document.createElement('div');
      resizer.className = 'col-resizer';
      resizer.title = 'Glisser pour redimensionner · Double-clic pour ajuster';

      resizer.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const startWidth = colEls[cIdx].getBoundingClientRect().width;
        document.body.classList.add('resizing-col');
        resizer.classList.add('active');

        const onMove = (moveEvent) => {
          const nextWidth = Math.max(56, Math.round(startWidth + (moveEvent.clientX - startX)));
          colWidths[h] = nextWidth;
          colEls[cIdx].style.width = `${nextWidth}px`;
          if (!popup.hidden && activeInput && activeCol === cIdx) {
            positionPopup(activeInput);
          }
        };

        const onUp = () => {
          document.body.classList.remove('resizing-col');
          resizer.classList.remove('active');
          window.removeEventListener('mousemove', onMove);
          window.removeEventListener('mouseup', onUp);
          saveColWidths();
        };

        window.addEventListener('mousemove', onMove);
        window.addEventListener('mouseup', onUp);
      });

      resizer.addEventListener('dblclick', (e) => {
        e.preventDefault();
        e.stopPropagation();
        let maxLen = h.length;
        state.rows.forEach((r) => {
          const len = (r[cIdx] || '').length;
          if (len > maxLen) maxLen = len;
        });
        const fitWidth = Math.min(540, Math.max(80, maxLen * 8 + 28));
        colWidths[h] = fitWidth;
        colEls[cIdx].style.width = `${fitWidth}px`;
        saveColWidths();
      });

      th.appendChild(resizer);
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);

    // Ensure at least 1 editable row
    if (state.headers.length > 0 && state.rows.length === 0) {
      state.rows.push(state.headers.map(() => ''));
    }

    // Body
    tbody.innerHTML = '';
    state.rows.forEach((rowArr, rIdx) => {
      const tr = document.createElement('tr');
      if (rIdx === activeRow) tr.classList.add('selected-row');

      const numTd = document.createElement('td');
      numTd.className = 'col-num';
      numTd.textContent = String(rIdx + 1);
      tr.appendChild(numTd);

      state.headers.forEach((h, cIdx) => {
        const td = document.createElement('td');
        const input = document.createElement('input');
        input.type = 'text';
        input.className = `cell-input ${colClass(h)}`;
        input.value = rowArr[cIdx] || '';
        input.dataset.row = String(rIdx);
        input.dataset.col = String(cIdx);
        input.spellcheck = false;

        input.addEventListener('focus', () => {
          if (blurTimer) {
            clearTimeout(blurTimer);
            blurTimer = null;
          }
          activeRow = rIdx;
          activeCol = cIdx;
          activeInput = input;
          acSelectedIndex = -1;
          updateSelectedRowHighlight();
          requestAnimationFrame(() => {
            if (activeInput === input) {
              requestSuggestions(input, rIdx, cIdx, false);
            }
          });
        });

        input.addEventListener('click', () => {
          if (blurTimer) {
            clearTimeout(blurTimer);
            blurTimer = null;
          }
          if (activeInput === input) {
            requestSuggestions(input, rIdx, cIdx, false);
          }
        });

        input.addEventListener('input', () => {
          state.rows[rIdx][cIdx] = input.value;
          acSelectedIndex = input.value.trim().length > 0 ? 0 : -1;
          commitEdit();
          requestSuggestions(input, rIdx, cIdx, input.value.trim().length > 0);
        });

        input.addEventListener('blur', () => {
          if (blurTimer) clearTimeout(blurTimer);
          blurTimer = setTimeout(() => {
            blurTimer = null;
            if (!document.activeElement || !document.activeElement.classList.contains('cell-input')) {
              hidePopup();
            }
          }, 150);
        });

        input.addEventListener('keydown', (e) => {
          const popupOpen = !popup.hidden && acItems.length > 0;

          if ((e.ctrlKey || e.shiftKey) && e.code === 'Space') {
            e.preventDefault();
            acSelectedIndex = 0;
            requestSuggestions(input, rIdx, cIdx, true);
            return;
          }

          if (e.key === 'ArrowDown') {
            if (popupOpen) {
              e.preventDefault();
              acSelectedIndex = (acSelectedIndex + 1) % acItems.length;
              renderPopup();
            } else if (rIdx + 1 < state.rows.length) {
              e.preventDefault();
              focusCell(rIdx + 1, cIdx);
            }
            return;
          }

          if (e.key === 'ArrowUp') {
            if (popupOpen) {
              e.preventDefault();
              acSelectedIndex =
                acSelectedIndex <= 0 ? acItems.length - 1 : acSelectedIndex - 1;
              renderPopup();
            } else if (rIdx > 0) {
              e.preventDefault();
              focusCell(rIdx - 1, cIdx);
            }
            return;
          }

          if (e.key === 'Escape') {
            if (popupOpen) {
              e.preventDefault();
              hidePopup();
            }
            return;
          }

          if (e.key === 'Enter') {
            e.preventDefault();
            if (popupOpen && acSelectedIndex >= 0) {
              applySuggestion(acSelectedIndex);
              // Advance to next column or next row
              if (cIdx + 1 < state.headers.length) {
                focusCell(rIdx, cIdx + 1);
              } else if (rIdx + 1 < state.rows.length) {
                focusCell(rIdx + 1, 0);
              } else {
                addEmptyRow(0);
              }
            } else {
              hidePopup();
              if (rIdx + 1 < state.rows.length) {
                focusCell(rIdx + 1, cIdx);
              } else {
                addEmptyRow(cIdx);
              }
            }
            return;
          }

          if (e.key === 'Tab') {
            if (popupOpen && acSelectedIndex >= 0 && input.value.trim().length > 0) {
              applySuggestion(acSelectedIndex);
            } else {
              hidePopup();
            }
            e.preventDefault();
            if (e.shiftKey) {
              if (cIdx > 0) {
                focusCell(rIdx, cIdx - 1);
              } else if (rIdx > 0) {
                focusCell(rIdx - 1, state.headers.length - 1);
              }
            } else {
              if (cIdx + 1 < state.headers.length) {
                focusCell(rIdx, cIdx + 1);
              } else if (rIdx + 1 < state.rows.length) {
                focusCell(rIdx + 1, 0);
              } else {
                addEmptyRow(0);
              }
            }
          }
        });

        td.appendChild(input);
        tr.appendChild(td);
      });

      tbody.appendChild(tr);
    });
  }

  popup.addEventListener('mousedown', (e) => {
    e.preventDefault();
  });

  document.getElementById('btn-add-row').addEventListener('click', () => addEmptyRow(0));
  document.getElementById('btn-del-row').addEventListener('click', deleteSelectedRow);
  document.getElementById('btn-rescan').addEventListener('click', () => {
    vscode.postMessage({ type: 'rescan' });
  });
  document.getElementById('btn-open-text').addEventListener('click', () => {
    vscode.postMessage({ type: 'openAsText' });
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg) return;

    if (msg.type === 'update') {
      const nextHeaders = msg.headers || [];
      const nextRows = msg.rows || [];
      const sameData =
        JSON.stringify(nextHeaders) === JSON.stringify(state.headers) &&
        JSON.stringify(nextRows) === JSON.stringify(state.rows) &&
        Boolean(msg.isOdooAccess) === state.isOdooAccess &&
        (msg.moduleName || '') === state.moduleName;
      if (sameData) return;

      state.headers = nextHeaders;
      state.rows = nextRows;
      state.isOdooAccess = Boolean(msg.isOdooAccess);
      state.moduleName = msg.moduleName || '';
      state.columnDocs = msg.columnDocs || {};

      // Preserve focus position and caret offset if possible
      const prevRow = activeRow;
      const prevCol = activeCol;
      const focusedEl =
        document.activeElement && document.activeElement.classList.contains('cell-input')
          ? document.activeElement
          : null;
      const selStart = focusedEl ? focusedEl.selectionStart : null;
      const selEnd = focusedEl ? focusedEl.selectionEnd : null;

      renderTable();
      if (focusedEl && state.rows.length > 0 && state.headers.length > 0) {
        focusCell(
          Math.min(prevRow, state.rows.length - 1),
          Math.min(prevCol, state.headers.length - 1),
          selStart,
          selEnd
        );
      }
    } else if (msg.type === 'contextUpdated') {
      if (activeInput && document.contains(activeInput)) {
        requestSuggestions(activeInput, activeRow, activeCol, false);
      }
    } else if (msg.type === 'suggestions') {
      if (msg.requestId !== latestReqId) return;
      acItems = msg.items || [];
      if (activeInput && activeInput.value.trim().length > 0 && acItems.length > 0 && acSelectedIndex < 0) {
        acSelectedIndex = 0;
      }
      renderPopup();
    }
  });

  vscode.postMessage({ type: 'ready' });
})();

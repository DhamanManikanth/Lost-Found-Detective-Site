const state = {
  items: [],
  matches: [],
  claims: [],
  dashboard: null,
  admin: null,
  health: null,
  activeItem: null,
  activeChallenge: null,
  activeMatch: null
};

const tabs = ['home', 'lost', 'found', 'dashboard', 'admin'];

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child !== null && child !== undefined) {
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
  }
  return node;
}

function showToast(message) {
  const toast = document.getElementById('global-toast');
  toast.textContent = message;
  toast.hidden = false;
  setTimeout(() => {
    toast.hidden = true;
  }, 5500);
}

function switchTab(target) {
  for (const name of tabs) {
    const btn = document.getElementById(`tab-${name}`);
    const panel = document.getElementById(`panel-${name}`);
    const active = name === target;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    panel.hidden = !active;
  }
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const data = await res.json();
  if (!res.ok) {
    const detail = Array.isArray(data.details) ? data.details.join(' ') : data.error;
    throw new Error(detail || 'Request failed');
  }
  return data;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve('');
    if (file.size > 2 * 1024 * 1024) {
      return reject(new Error('Image must be smaller than 2 MB.'));
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Unable to read image file.'));
    reader.readAsDataURL(file);
  });
}

async function refreshItemsOnly() {
  const type = document.getElementById('filter-type').value;
  const search = document.getElementById('filter-search').value.trim();
  const params = new URLSearchParams();
  if (type) params.set('type', type);
  if (search) params.set('search', search);
  const res = await api(`/api/items?${params.toString()}`);
  state.items = res.items;
  renderRecentItems();
}

async function refreshAll() {
  const dashEmail = document.getElementById('dash-email-filter').value;
  const type = document.getElementById('filter-type').value;
  const search = document.getElementById('filter-search').value.trim();
  const itemParams = new URLSearchParams();
  if (type) itemParams.set('type', type);
  if (search) itemParams.set('search', search);

  const [health, itemsRes, matchesRes, dashRes, adminRes] = await Promise.all([
    api('/api/health'),
    api(`/api/items?${itemParams.toString()}`),
    api('/api/matches'),
    api(`/api/dashboard?email=${encodeURIComponent(dashEmail)}`),
    api('/api/admin/overview')
  ]);

  state.health = health;
  state.items = itemsRes.items;
  state.matches = matchesRes.matches;
  state.dashboard = dashRes;
  state.admin = adminRes;

  renderHeaderStats();
  renderHomeMatches();
  renderRecentItems();
  renderDashboard();
  renderAdmin();
}

function renderHeaderStats() {
  const pill = document.getElementById('ai-status-pill');
  const live = state.health?.googleServices?.geminiConfigured;
  pill.textContent = live
    ? `● AI MATCHING · ${state.health.googleServices.geminiModel.toUpperCase()} LIVE`
    : '● AI MATCHING · SEMANTIC & VISUAL ENGINE';

  document.getElementById('stat-total').textContent = String(state.health.stats.totalItems);
  document.getElementById('stat-matches').textContent = String(state.health.stats.matches);
  document.getElementById('stat-recovered').textContent = String(state.health.stats.recovered);

  const unread = (state.dashboard?.notifications || []).filter((n) => !n.read).length;
  document.getElementById('badge-dash').textContent = String(unread + (state.dashboard?.claims?.length || 0));
}

function renderHomeMatches() {
  const grid = document.getElementById('home-matches-grid');
  grid.innerHTML = '';

  const activeMatches = state.matches.filter((m) => m.status !== 'recovered');
  if (activeMatches.length === 0) {
    grid.appendChild(el('p', { className: 'card', textContent: 'No potential matches yet. Submit a lost or found report to run AI matching.' }));
    return;
  }

  for (const match of activeMatches) {
    const found = match.foundItem;
    const lost = match.lostItem;
    const displayItem = found || lost;
    if (!displayItem) continue;

    const pct = Math.round(match.score * 100);
    grid.appendChild(
      el('article', { className: 'card item-card' }, [
        displayItem.imageDataUrl
          ? el('img', { src: displayItem.imageDataUrl, alt: `${displayItem.title} preview`, className: 'item-thumb' })
          : null,
        el('div', { className: 'tag-row' }, [
          el('span', { className: 'tag tag-found', textContent: `${pct}% Match Score` }),
          el('span', { className: 'tag', textContent: displayItem.category })
        ]),
        el('h3', { textContent: displayItem.title }),
        el('p', { className: 'field-hint', textContent: `Possible match for: ${lost?.title || 'Lost report'}` }),
        el('p', {
          className: 'field-hint',
          textContent: `${displayItem.location || 'General area'} · ${new Date(displayItem.timestamp).toLocaleDateString()}`
        }),
        el('button', {
          type: 'button',
          className: 'btn btn-periwinkle btn-sm',
          textContent: 'VIEW MATCH →',
          onClick: () => openVerifyModal(found || displayItem, match)
        })
      ])
    );
  }
}

function renderRecentItems() {
  const grid = document.getElementById('items-grid');
  grid.innerHTML = '';

  const visible = state.items.filter((i) => !['recovered', 'expired', 'removed'].includes(i.status));
  if (visible.length === 0) {
    grid.appendChild(el('p', { className: 'card', textContent: 'No active reports match your search.' }));
    return;
  }

  for (const item of visible) {
    grid.appendChild(
      el('article', { className: 'card item-card' }, [
        item.imageDataUrl
          ? el('img', { src: item.imageDataUrl, alt: `${item.title} preview`, className: 'item-thumb' })
          : null,
        el('div', { className: 'tag-row' }, [
          el('span', { className: `tag tag-${item.type}`, textContent: item.type }),
          el('span', { className: 'tag tag-status', textContent: item.status }),
          el('span', { className: 'tag', textContent: item.category })
        ]),
        el('h3', { textContent: item.title }),
        el('p', { textContent: item.description }),
        el('p', {
          className: 'field-hint',
          textContent: `${item.location || 'Location not specified'} · ${new Date(item.timestamp).toLocaleDateString()}`
        }),
        item.type === 'found'
          ? el('button', {
              type: 'button',
              className: 'btn btn-ink btn-sm',
              textContent: 'CLAIM THIS ITEM →',
              onClick: () => openVerifyModal(item, null)
            })
          : null
      ])
    );
  }
}

async function openVerifyModal(item, match = null) {
  state.activeItem = item;
  state.activeMatch = match;
  state.activeChallenge = null;

  const modal = document.getElementById('verify-modal');
  document.getElementById('verify-modal-title').textContent = `Verify Ownership: ${item.title}`;
  document.getElementById('verify-modal-subtitle').textContent =
    `${item.category} · ${item.location || 'General location'} · ${new Date(item.timestamp).toLocaleDateString()}`;

  const breakdownBox = document.getElementById('verify-match-breakdown');
  if (match) {
    breakdownBox.hidden = false;
    breakdownBox.innerHTML = '';
    breakdownBox.appendChild(
      el('strong', { textContent: `AI Similarity: ${Math.round(match.score * 100)}% (Not proof of ownership)` })
    );
    breakdownBox.appendChild(el('p', { className: 'field-hint', textContent: match.reasoning }));
  } else {
    breakdownBox.hidden = true;
  }

  document.getElementById('claim-feedback').hidden = true;
  document.getElementById('claim-form').reset();
  const mcqContainer = document.getElementById('claim-mcq-container');
  mcqContainer.innerHTML = '';
  mcqContainer.appendChild(el('p', { className: 'field-hint', textContent: 'Loading verification questions...' }));

  modal.hidden = false;

  try {
    const challenge = await api(`/api/items/${encodeURIComponent(item.id)}/challenge`);
    state.activeChallenge = challenge;
    mcqContainer.innerHTML = '';

    challenge.questions.forEach((q, qIdx) => {
      const fieldset = el('fieldset', { className: 'form-fieldset' }, [
        el('legend', { textContent: `${qIdx + 1}. ${q.question}` })
      ]);
      const optionsWrap = el('div', { className: 'mcq-options' });
      q.options.forEach((optText, optIdx) => {
        const radio = el('input', {
          type: 'radio',
          name: `mcq-${qIdx}`,
          value: String(optIdx),
          required: 'true'
        });
        optionsWrap.appendChild(
          el('label', { className: 'mcq-option' }, [radio, el('span', { textContent: optText })])
        );
      });
      fieldset.appendChild(optionsWrap);
      mcqContainer.appendChild(fieldset);
    });
  } catch (err) {
    mcqContainer.innerHTML = '';
    mcqContainer.appendChild(el('p', { className: 'form-error', textContent: err.message }));
  }
}

function renderSimpleItemList(containerId, items, emptyText) {
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  if (!items || items.length === 0) {
    container.appendChild(el('p', { className: 'field-hint', textContent: emptyText }));
    return;
  }
  for (const item of items) {
    container.appendChild(
      el('div', { className: 'sub-box' }, [
        el('div', { className: 'tag-row' }, [
          el('span', { className: `tag tag-${item.type}`, textContent: item.type }),
          el('span', { className: 'tag tag-status', textContent: item.status })
        ]),
        el('strong', { textContent: item.title }),
        el('p', { className: 'field-hint', textContent: `${item.location || 'No location'} · ${new Date(item.timestamp).toLocaleDateString()}` })
      ])
    );
  }
}

function renderDashboard() {
  const d = state.dashboard;
  if (!d) return;

  renderSimpleItemList('dash-lost-list', d.myLostItems, 'No active lost reports.');
  renderSimpleItemList('dash-found-list', d.myFoundItems, 'No active found reports.');
  renderSimpleItemList('dash-resolved-list', d.resolvedItems, 'No resolved items yet.');

  const matchesEl = document.getElementById('dash-matches-list');
  matchesEl.innerHTML = '';
  if (d.potentialMatches.length === 0) {
    matchesEl.appendChild(el('p', { className: 'field-hint', textContent: 'No potential matches yet.' }));
  } else {
    for (const m of d.potentialMatches) {
      matchesEl.appendChild(
        el('div', { className: 'sub-box' }, [
          el('div', { className: 'tag-row' }, [
            el('span', { className: 'tag tag-found', textContent: `${Math.round(m.score * 100)}% Similarity` }),
            el('span', { className: 'tag tag-status', textContent: m.status })
          ]),
          el('strong', { textContent: `${m.lostItem?.title || m.lostItemId} ↔ ${m.foundItem?.title || m.foundItemId}` }),
          el('p', { className: 'field-hint', textContent: m.reasoning }),
          m.foundItem
            ? el('button', {
                type: 'button',
                className: 'btn btn-periwinkle btn-sm',
                textContent: 'VIEW MATCH →',
                onClick: () => openVerifyModal(m.foundItem, m)
              })
            : null
        ])
      );
    }
  }

  const claimsEl = document.getElementById('dash-claims-list');
  claimsEl.innerHTML = '';
  if (d.claims.length === 0) {
    claimsEl.appendChild(el('p', { className: 'field-hint', textContent: 'No claims or verifications yet.' }));
  } else {
    for (const c of d.claims) {
      const box = el('div', { className: 'sub-box stack-list' }, [
        el('div', { className: 'tag-row' }, [
          el('span', { className: 'tag tag-periwinkle', textContent: c.status.replaceAll('_', ' ') }),
          el('span', { className: 'field-hint', textContent: `Claimant: ${c.claimantName} (${c.claimantEmail})` })
        ]),
        el('strong', { textContent: `${c.item?.title || c.itemId} (Claimed as: ${c.itemName})` }),
        el('p', { className: 'field-hint', textContent: c.evaluation?.feedback || '' })
      ]);

      // Finder confirmation controls
      if (c.status === 'pending_finder_confirmation' || c.status === 'manual_review') {
        if (Array.isArray(c.formattedQA)) {
          const qaList = el('div', { className: 'stack-list' });
          c.formattedQA.forEach((qa) => {
            qaList.appendChild(
              el('p', { className: 'field-hint', textContent: `Q: ${qa.question} → "${qa.selectedOption}"` })
            );
          });
          box.appendChild(qaList);
        }

        box.appendChild(
          el('div', { className: 'btn-row' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-sage btn-sm',
              textContent: 'CONFIRM OWNERSHIP',
              onClick: async () => {
                await api(`/api/claims/${encodeURIComponent(c.id)}/review`, {
                  method: 'POST',
                  body: JSON.stringify({ decision: 'approve', notes: 'Confirmed by finder.' })
                });
                showToast('Ownership confirmed! Claimant can now schedule handover.');
                await refreshAll();
              }
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-white btn-sm',
              textContent: 'MANUAL REVIEW',
              onClick: async () => {
                await api(`/api/claims/${encodeURIComponent(c.id)}/review`, {
                  method: 'POST',
                  body: JSON.stringify({ decision: 'manual_review', notes: 'Flagged for admin review.' })
                });
                showToast('Flagged for manual admin review.');
                await refreshAll();
              }
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-coral btn-sm',
              textContent: 'REJECT',
              onClick: async () => {
                await api(`/api/claims/${encodeURIComponent(c.id)}/review`, {
                  method: 'POST',
                  body: JSON.stringify({ decision: 'reject', notes: 'Answers did not match.' })
                });
                showToast('Claim rejected.');
                await refreshAll();
              }
            })
          ])
        );
      }

      // Safe handover scheduling once finder confirms
      if (c.status === 'verified') {
        const schedForm = el('form', { className: 'stack-list' });
        const locInput = el('input', {
          type: 'text',
          required: 'true',
          value: c.item?.location ? `${c.item.location} — Reception Desk` : 'Main Reception Desk'
        });
        const defaultTime = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 16);
        const timeInput = el('input', { type: 'datetime-local', required: 'true', value: defaultTime });
        schedForm.appendChild(el('label', { textContent: 'Handover Meeting Spot' }));
        schedForm.appendChild(locInput);
        schedForm.appendChild(el('label', { textContent: 'Handover Date & Time' }));
        schedForm.appendChild(timeInput);
        schedForm.appendChild(el('button', { type: 'submit', className: 'btn btn-ink btn-sm', textContent: 'COORDINATE HANDOVER' }));
        schedForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          await api(`/api/claims/${encodeURIComponent(c.id)}/schedule`, {
            method: 'POST',
            body: JSON.stringify({
              handoffLocation: locInput.value.trim(),
              scheduledTime: new Date(timeInput.value).toISOString()
            })
          });
          showToast('Handover scheduled and pickup code issued!');
          await refreshAll();
        });
        box.appendChild(schedForm);
      }

      if (c.status === 'handoff_scheduled' && c.recovery) {
        box.appendChild(
          el('div', { className: 'btn-row' }, [
            el('span', { className: 'pickup-code', textContent: c.recovery.pickupCode }),
            el('span', { className: 'field-hint', textContent: `${c.recovery.handoffLocation} · ${new Date(c.recovery.scheduledTime).toLocaleString()}` }),
            el('button', {
              type: 'button',
              className: 'btn btn-sage btn-sm',
              textContent: 'MARK RETURNED',
              onClick: async () => {
                await api(`/api/claims/${encodeURIComponent(c.id)}/recover`, { method: 'POST' });
                showToast('Item marked as returned!');
                await refreshAll();
              }
            })
          ])
        );
      }

      claimsEl.appendChild(box);
    }
  }

  const notifsEl = document.getElementById('dash-notifs-list');
  notifsEl.innerHTML = '';
  if (d.notifications.length === 0) {
    notifsEl.appendChild(el('p', { className: 'field-hint', textContent: 'No notifications.' }));
  } else {
    for (const n of d.notifications) {
      notifsEl.appendChild(
        el('div', { className: 'sub-box' }, [
          el('strong', { textContent: n.title }),
          el('p', { className: 'field-hint', textContent: n.message }),
          !n.read
            ? el('button', {
                type: 'button',
                className: 'btn btn-white btn-sm',
                textContent: 'MARK READ',
                onClick: async () => {
                  await api(`/api/notifications/${encodeURIComponent(n.id)}/read`, { method: 'POST' });
                  await refreshAll();
                }
              })
            : el('span', { className: 'field-hint', textContent: 'Read' })
        ])
      );
    }
  }
}

function renderAdmin() {
  const a = state.admin;
  if (!a) return;

  const claimsEl = document.getElementById('admin-claims-list');
  claimsEl.innerHTML = '';
  if (a.suspiciousClaims.length === 0) {
    claimsEl.appendChild(el('p', { className: 'field-hint', textContent: 'No suspicious claims or disputes.' }));
  } else {
    for (const c of a.suspiciousClaims) {
      claimsEl.appendChild(
        el('div', { className: 'sub-box stack-list' }, [
          el('strong', { textContent: `${c.item?.title || c.itemId} — Claim by ${c.claimantName}` }),
          el('p', { className: 'field-hint', textContent: `Status: ${c.status} · ${c.evaluation?.feedback || ''}` }),
          el('div', { className: 'btn-row' }, [
            el('button', {
              type: 'button',
              className: 'btn btn-sage btn-sm',
              textContent: 'APPROVE DISPUTE',
              onClick: async () => {
                await api(`/api/claims/${encodeURIComponent(c.id)}/review`, {
                  method: 'POST',
                  body: JSON.stringify({ decision: 'approve', notes: 'Approved by Admin.' })
                });
                showToast('Claim approved by Admin.');
                await refreshAll();
              }
            }),
            el('button', {
              type: 'button',
              className: 'btn btn-coral btn-sm',
              textContent: 'REJECT CLAIM',
              onClick: async () => {
                await api(`/api/claims/${encodeURIComponent(c.id)}/review`, {
                  method: 'POST',
                  body: JSON.stringify({ decision: 'reject', notes: 'Rejected by Admin.' })
                });
                showToast('Claim rejected by Admin.');
                await refreshAll();
              }
            })
          ])
        ])
      );
    }
  }

  const itemsEl = document.getElementById('admin-items-list');
  itemsEl.innerHTML = '';
  for (const item of a.items) {
    const statusSelect = el('select', {}, ['open', 'matched', 'verified', 'recovered', 'expired', 'removed'].map((st) =>
      el('option', { value: st, textContent: st, ...(item.status === st ? { selected: 'true' } : {}) })
    ));
    statusSelect.addEventListener('change', async () => {
      await api(`/api/admin/items/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: statusSelect.value })
      });
      showToast(`Updated "${item.title}" to ${statusSelect.value}.`);
      await refreshAll();
    });

    itemsEl.appendChild(
      el('div', { className: 'sub-box btn-row' }, [
        el('div', { style: 'flex: 1 1 260px' }, [
          el('span', { className: `tag tag-${item.type}`, textContent: item.type }),
          el('strong', { textContent: ` ${item.title}` }),
          el('p', { className: 'field-hint', textContent: `${item.contactName} (${item.contactEmail || ''})` })
        ]),
        statusSelect,
        el('button', {
          type: 'button',
          className: 'btn btn-coral btn-sm',
          textContent: 'REMOVE',
          onClick: async () => {
            await api(`/api/admin/items/${encodeURIComponent(item.id)}`, {
              method: 'PATCH',
              body: JSON.stringify({ status: 'removed' })
            });
            showToast('Report removed.');
            await refreshAll();
          }
        })
      ])
    );
  }

  const usersEl = document.getElementById('admin-users-list');
  usersEl.innerHTML = '';
  for (const u of a.users) {
    usersEl.appendChild(
      el('div', { className: 'sub-box btn-row' }, [
        el('div', { style: 'flex: 1 1 260px' }, [
          el('strong', { textContent: `${u.name} (${u.email})` }),
          el('p', { className: 'field-hint', textContent: `Reports: ${u.reportsCount} · Status: ${u.suspended ? 'Suspended' : 'Active'}` })
        ]),
        el('button', {
          type: 'button',
          className: `btn btn-sm ${u.suspended ? 'btn-sage' : 'btn-coral'}`,
          textContent: u.suspended ? 'REACTIVATE' : 'SUSPEND',
          onClick: async () => {
            await api('/api/admin/users', {
              method: 'PATCH',
              body: JSON.stringify({ email: u.email, suspended: !u.suspended })
            });
            showToast(`User ${u.email} ${u.suspended ? 'reactivated' : 'suspended'}.`);
            await refreshAll();
          }
        })
      ])
    );
  }
}

async function handleReportSubmit(form, type, errorId, submitBtnId) {
  const errorBox = document.getElementById(errorId);
  const submitBtn = document.getElementById(submitBtnId);
  errorBox.hidden = true;
  const origLabel = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting...';

  try {
    const file = form.image.files?.[0];
    const imageDataUrl = await readFileAsDataUrl(file);
    const tsVal = form.timestamp.value ? new Date(form.timestamp.value).toISOString() : new Date().toISOString();

    const result = await api('/api/items', {
      method: 'POST',
      body: JSON.stringify({
        type,
        title: form.title.value,
        category: form.category.value,
        location: form.location.value,
        timestamp: tsVal,
        color: form.color.value,
        description: form.description.value,
        secretDetails: type === 'found' ? form.secretDetails.value : '',
        imageDataUrl,
        contactName: form.contactName.value,
        contactEmail: form.contactEmail.value
      })
    });

    form.reset();
    await refreshAll();
    const matchCount = result.matchesCreated?.length || 0;
    showToast(
      matchCount > 0
        ? `Report saved! AI found ${matchCount} potential match(es) — check Home or Dashboard.`
        : 'Report saved! We will notify you automatically if a match appears.'
    );
    switchTab('home');
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.hidden = false;
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = origLabel;
  }
}

function setupEventListeners() {
  for (const name of tabs) {
    document.getElementById(`tab-${name}`).addEventListener('click', () => switchTab(name));
  }

  document.getElementById('home-lost-btn').addEventListener('click', () => switchTab('lost'));
  document.getElementById('home-found-btn').addEventListener('click', () => switchTab('found'));

  document.getElementById('filter-type').addEventListener('change', refreshItemsOnly);
  document.getElementById('filter-search').addEventListener('input', refreshItemsOnly);
  document.getElementById('dash-email-filter').addEventListener('change', refreshAll);

  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  const localNow = now.toISOString().slice(0, 16);
  document.getElementById('lost-timestamp').value = localNow;
  document.getElementById('found-timestamp').value = localNow;

  document.getElementById('lost-form').addEventListener('submit', (e) => {
    e.preventDefault();
    handleReportSubmit(e.target, 'lost', 'lost-error', 'lost-submit-btn');
  });

  document.getElementById('found-form').addEventListener('submit', (e) => {
    e.preventDefault();
    handleReportSubmit(e.target, 'found', 'found-error', 'found-submit-btn');
  });

  document.getElementById('close-verify-modal').addEventListener('click', () => {
    document.getElementById('verify-modal').hidden = true;
  });

  document.getElementById('claim-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.activeItem || !state.activeChallenge) return;

    const feedbackEl = document.getElementById('claim-feedback');
    const submitBtn = document.getElementById('claim-submit-btn');
    feedbackEl.hidden = true;

    const form = e.target;
    const selectedAnswers = state.activeChallenge.questions.map((_, qIdx) => {
      const checked = form.querySelector(`input[name="mcq-${qIdx}"]:checked`);
      return checked ? Number(checked.value) : -1;
    });

    if (selectedAnswers.some((idx) => idx < 0)) {
      feedbackEl.className = 'form-error full-span';
      feedbackEl.textContent = 'Please answer all verification questions.';
      feedbackEl.hidden = false;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';

    try {
      await api(`/api/items/${encodeURIComponent(state.activeItem.id)}/claim`, {
        method: 'POST',
        body: JSON.stringify({
          challengeId: state.activeChallenge.challengeId,
          itemName: form.itemName.value,
          selectedAnswers,
          claimantName: form.claimantName.value,
          claimantEmail: form.claimantEmail.value,
          claimantNote: form.claimantNote.value
        })
      });
      document.getElementById('verify-modal').hidden = true;
      await refreshAll();
      showToast('Claim submitted! The finder will review and confirm your answers in the Dashboard.');
      switchTab('dashboard');
    } catch (err) {
      feedbackEl.className = 'form-error full-span';
      feedbackEl.textContent = err.message;
      feedbackEl.hidden = false;
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Submit Claim for Finder Confirmation';
    }
  });

  document.getElementById('reset-demo-btn').addEventListener('click', async () => {
    await api('/api/demo/reset', { method: 'POST' });
    await refreshAll();
    showToast('Demo data reset.');
  });
}

if (typeof document !== 'undefined') {
  setupEventListeners();
  refreshAll().catch((err) => {
    showToast(`Unable to load platform: ${err.message}`);
  });
}

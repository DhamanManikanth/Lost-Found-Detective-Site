const state = {
  items: [],
  claims: [],
  notifications: [],
  agentLogs: [],
  health: null,
  imageDataUrl: '',
  selectedItem: null,
  activeChallenge: null
};

const tabs = ['find', 'report', 'agents'];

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
  }, 5000);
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
    throw new Error(detail || 'Something went wrong. Please try again.');
  }
  return data;
}

async function fetchFilteredItems() {
  const type = document.getElementById('filter-type').value;
  const search = document.getElementById('filter-search').value.trim();
  const params = new URLSearchParams();
  if (type) params.set('type', type);
  if (search) params.set('search', search);
  const res = await api(`/api/items?${params.toString()}`);
  state.items = res.items;
  renderItems();
}

async function refreshAll() {
  const type = document.getElementById('filter-type').value;
  const search = document.getElementById('filter-search').value.trim();
  const params = new URLSearchParams();
  if (type) params.set('type', type);
  if (search) params.set('search', search);

  const [health, itemsRes, claimsRes, notifsRes, logsRes] = await Promise.all([
    api('/api/health'),
    api(`/api/items?${params.toString()}`),
    api('/api/claims'),
    api('/api/notifications'),
    api('/api/agent-logs')
  ]);

  state.health = health;
  state.items = itemsRes.items;
  state.claims = claimsRes.claims;
  state.notifications = notifsRes.notifications;
  state.agentLogs = logsRes.logs;

  renderHeaderAndStats();
  renderItems();
  renderClaimsAndActivity();
}

function renderHeaderAndStats() {
  const pill = document.getElementById('ai-status-pill');
  const live = state.health?.googleServices?.geminiConfigured;
  pill.textContent = live
    ? `● AI-POWERED RECOVERY · ${state.health.googleServices.geminiModel.toUpperCase()} LIVE`
    : '● AI-POWERED RECOVERY · GOOGLE GEMINI';

  const unread = state.notifications.filter((n) => !n.read).length;
  document.getElementById('stat-total').textContent = String(state.health.stats.totalItems);
  document.getElementById('stat-claims').textContent = String(state.health.stats.claims);
  document.getElementById('stat-recovered').textContent = String(state.health.stats.recovered);
  document.getElementById('stat-alerts').textContent = String(unread);

  document.getElementById('badge-items').textContent = String(state.health.stats.totalItems);
  document.getElementById('badge-claims').textContent = String(state.claims.length);
}

async function openClaimStep(item) {
  state.selectedItem = item;
  state.activeChallenge = null;
  renderItems();

  const section = document.getElementById('claim-section');
  document.getElementById('claim-selected-title').textContent = item.title;
  document.getElementById('claim-selected-desc').textContent = item.description;
  document.getElementById('claim-feedback').hidden = true;
  document.getElementById('claim-form').reset();

  const mcqContainer = document.getElementById('claim-mcq-container');
  mcqContainer.innerHTML = '';
  mcqContainer.appendChild(el('p', { className: 'field-hint', textContent: 'Preparing verification questions...' }));

  section.hidden = false;
  section.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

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
          el('label', { className: 'mcq-option' }, [
            radio,
            el('span', { textContent: optText })
          ])
        );
      });
      fieldset.appendChild(optionsWrap);
      mcqContainer.appendChild(fieldset);
    });
  } catch (err) {
    mcqContainer.innerHTML = '';
    mcqContainer.appendChild(el('p', { className: 'form-error', textContent: err.message }));
  }

  document.getElementById('claim-item-name').focus();
}

function renderItems() {
  const grid = document.getElementById('items-grid');
  grid.innerHTML = '';

  if (state.items.length === 0) {
    grid.appendChild(el('p', { className: 'card', textContent: 'No items match your search.' }));
    return;
  }

  for (const item of state.items) {
    const isSelected = state.selectedItem?.id === item.id;
    const locationLabel = item.location ? `Location: ${item.location}` : 'Location: Not specified';

    const card = el(
      'article',
      {
        className: `card item-card${isSelected ? ' selected' : ''}`,
        onClick: () => openClaimStep(item)
      },
      [
        item.imageDataUrl
          ? el('img', { src: item.imageDataUrl, alt: `${item.title} photo`, className: 'item-thumb' })
          : null,
        el('div', { className: 'tag-row' }, [
          el('span', { className: `tag tag-${item.type}`, textContent: item.type }),
          el('span', { className: 'tag tag-status', textContent: item.status }),
          el('span', { className: 'tag', textContent: item.category })
        ]),
        el('h3', { textContent: item.title }),
        el('p', { textContent: item.description }),
        el('p', { className: 'field-hint', textContent: `${locationLabel} · ${new Date(item.timestamp).toLocaleString()}` }),
        el('button', {
          type: 'button',
          className: 'btn btn-periwinkle btn-sm',
          textContent: 'THIS IS MINE — NEXT STEP →',
          onClick: (e) => {
            e.stopPropagation();
            openClaimStep(item);
          }
        })
      ]
    );
    grid.appendChild(card);
  }
}

function renderClaimsAndActivity() {
  const claimsEl = document.getElementById('claims-list');
  claimsEl.innerHTML = '';

  if (state.claims.length === 0) {
    claimsEl.appendChild(
      el('p', {
        className: 'card',
        textContent: 'No claims yet. Go to FIND, select an item that belongs to you, and take the next step.'
      })
    );
  } else {
    for (const claim of state.claims) {
      const card = el('article', { className: 'card stack-list' });
      card.appendChild(
        el('div', { className: 'tag-row' }, [
          el('span', { className: 'tag tag-found', textContent: claim.status.replace('_', ' ') }),
          el('span', { className: 'field-hint', textContent: `Claimed as: ${claim.itemName}` })
        ])
      );
      card.appendChild(el('strong', { textContent: claim.item?.title || claim.itemId }));
      card.appendChild(el('p', { textContent: claim.evaluation?.feedback || '' }));

      if (claim.status === 'verified') {
        const schedForm = el('form', { className: 'sub-box stack-list' });
        schedForm.appendChild(el('h3', { textContent: 'Arrange Safe Pickup' }));
        const locInput = el('input', {
          id: `${claim.id}-loc`,
          type: 'text',
          required: 'true',
          value: claim.item?.location
            ? `${claim.item.location} — Reception Desk`
            : 'Main Reception / Lost & Found Desk'
        });
        const defaultTime = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 16);
        const timeInput = el('input', {
          id: `${claim.id}-time`,
          type: 'datetime-local',
          required: 'true',
          value: defaultTime
        });
        schedForm.appendChild(
          el('div', { className: 'form-field' }, [
            el('label', { for: `${claim.id}-loc`, textContent: 'Meeting Spot' }),
            locInput
          ])
        );
        schedForm.appendChild(
          el('div', { className: 'form-field' }, [
            el('label', { for: `${claim.id}-time`, textContent: 'Pickup Date & Time' }),
            timeInput
          ])
        );
        schedForm.appendChild(
          el('button', { type: 'submit', className: 'btn btn-sage', textContent: 'SCHEDULE HANDOFF' })
        );
        schedForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            await api(`/api/claims/${encodeURIComponent(claim.id)}/schedule`, {
              method: 'POST',
              body: JSON.stringify({
                handoffLocation: locInput.value.trim(),
                scheduledTime: new Date(timeInput.value).toISOString()
              })
            });
            showToast('Pickup scheduled and code generated!');
            await refreshAll();
          } catch (err) {
            showToast(err.message);
          }
        });
        card.appendChild(schedForm);
      }

      if (claim.status === 'handoff_scheduled' && claim.recovery) {
        card.appendChild(
          el('div', { className: 'sub-box stack-list' }, [
            el('h3', { textContent: 'Pickup Scheduled' }),
            el('p', {}, [
              'Pickup Code: ',
              el('span', { className: 'pickup-code', textContent: claim.recovery.pickupCode })
            ]),
            el('p', {
              textContent: `${claim.recovery.handoffLocation} · ${new Date(claim.recovery.scheduledTime).toLocaleString()}`
            }),
            el('div', {}, [
              el('button', {
                type: 'button',
                className: 'btn btn-sage btn-sm',
                textContent: 'MARK AS RETURNED',
                onClick: async () => {
                  await api(`/api/claims/${encodeURIComponent(claim.id)}/recover`, { method: 'POST' });
                  showToast('Item marked as returned!');
                  await refreshAll();
                }
              })
            ])
          ])
        );
      }

      if (claim.status === 'recovered') {
        card.appendChild(
          el('div', { className: 'sub-box' }, [
            el('strong', { textContent: `Returned to owner (${claim.recovery?.pickupCode || 'Completed'}).` })
          ])
        );
      }

      claimsEl.appendChild(card);
    }
  }

  const notifsEl = document.getElementById('notifications-list');
  notifsEl.innerHTML = '';
  if (state.notifications.length === 0) {
    notifsEl.appendChild(el('p', { className: 'card', textContent: 'No notifications yet.' }));
  } else {
    for (const n of state.notifications) {
      notifsEl.appendChild(
        el('article', { className: 'card' }, [
          el('div', { className: 'tag-row' }, [
            el('span', { className: 'tag tag-status', textContent: n.type.replace('_', ' ') }),
            el('span', { className: 'field-hint', textContent: n.recipientEmail })
          ]),
          el('h3', { textContent: n.title }),
          el('p', { textContent: n.message }),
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

  const logsEl = document.getElementById('agent-logs-list');
  logsEl.innerHTML = '';
  for (const log of state.agentLogs) {
    logsEl.appendChild(
      el('article', { className: 'card' }, [
        el('div', { className: 'tag-row' }, [
          el('span', { className: 'tag tag-found', textContent: log.agent }),
          el('span', { className: 'field-hint', textContent: new Date(log.timestamp).toLocaleTimeString() })
        ]),
        el('strong', { textContent: log.action }),
        el('p', { className: 'field-hint', textContent: log.detail })
      ])
    );
  }
}

function setupEventListeners() {
  for (const name of tabs) {
    document.getElementById(`tab-${name}`).addEventListener('click', () => switchTab(name));
  }

  document.getElementById('cta-find-btn').addEventListener('click', () => {
    switchTab('find');
    document.getElementById('filter-search').focus();
  });

  document.getElementById('cta-report-btn').addEventListener('click', () => {
    switchTab('report');
    document.getElementById('item-title').focus();
  });

  document.getElementById('filter-type').addEventListener('change', fetchFilteredItems);
  document.getElementById('filter-search').addEventListener('input', fetchFilteredItems);

  document.getElementById('close-claim-btn').addEventListener('click', () => {
    state.selectedItem = null;
    document.getElementById('claim-section').hidden = true;
    renderItems();
  });

  document.getElementById('claim-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.selectedItem || !state.activeChallenge) return;

    const feedbackEl = document.getElementById('claim-feedback');
    feedbackEl.hidden = true;
    const form = e.target;

    const selectedAnswers = state.activeChallenge.questions.map((_, qIdx) => {
      const checked = form.querySelector(`input[name="mcq-${qIdx}"]:checked`);
      return checked ? Number(checked.value) : -1;
    });

    if (selectedAnswers.some((idx) => idx < 0)) {
      feedbackEl.className = 'form-error full-span';
      feedbackEl.textContent = 'Please select an answer for every verification question.';
      feedbackEl.hidden = false;
      return;
    }

    try {
      const res = await api(`/api/items/${encodeURIComponent(state.selectedItem.id)}/claim`, {
        method: 'POST',
        body: JSON.stringify({
          challengeId: state.activeChallenge.challengeId,
          itemName: form.itemName.value,
          selectedAnswers,
          claimantName: form.claimantName.value,
          claimantEmail: form.claimantEmail.value
        })
      });

      await refreshAll();
      if (res.claim.status === 'verified') {
        showToast('Ownership confirmed! Arrange your pickup in the Activity tab.');
        document.getElementById('claim-section').hidden = true;
        state.selectedItem = null;
        switchTab('agents');
      } else {
        feedbackEl.className = 'form-error full-span';
        feedbackEl.textContent = res.claim.evaluation?.feedback || 'Details did not match. Please try again.';
        feedbackEl.hidden = false;
      }
    } catch (err) {
      feedbackEl.className = 'form-error full-span';
      feedbackEl.textContent = err.message;
      feedbackEl.hidden = false;
    }
  });

  document.querySelectorAll('input[name="type"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      document.getElementById('secret-details-group').hidden = e.target.value !== 'found';
    });
  });

  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById('item-timestamp').value = now.toISOString().slice(0, 16);

  document.getElementById('item-image').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('Please choose an image smaller than 2 MB.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      state.imageDataUrl = String(reader.result || '');
      document.getElementById('image-preview').src = state.imageDataUrl;
      document.getElementById('image-preview-wrap').hidden = false;
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('clear-image-btn').addEventListener('click', () => {
    state.imageDataUrl = '';
    document.getElementById('item-image').value = '';
    document.getElementById('image-preview-wrap').hidden = true;
  });

  document.getElementById('report-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorBox = document.getElementById('form-error');
    errorBox.hidden = true;

    const form = e.target;
    const type = form.querySelector('input[name="type"]:checked').value;
    const payload = {
      type,
      title: form.title.value,
      category: form.category.value,
      color: form.color.value,
      location: form.location.value,
      timestamp: new Date(form.timestamp.value).toISOString(),
      description: form.description.value,
      secretDetails: type === 'found' ? form.secretDetails.value : '',
      imageDataUrl: state.imageDataUrl,
      contactName: form.contactName.value,
      contactEmail: form.contactEmail.value
    };

    try {
      await api('/api/items', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      form.reset();
      state.imageDataUrl = '';
      document.getElementById('image-preview-wrap').hidden = true;
      document.getElementById('secret-details-group').hidden = true;
      await refreshAll();
      showToast('Report submitted! It is now listed under Find Missing Items.');
      switchTab('find');
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    }
  });

  document.getElementById('reset-demo-btn').addEventListener('click', async () => {
    await api('/api/demo/reset', { method: 'POST' });
    state.selectedItem = null;
    document.getElementById('claim-section').hidden = true;
    await refreshAll();
    showToast('Demo data reset.');
  });
}

setupEventListeners();
refreshAll().catch((err) => {
  showToast(`Unable to load platform: ${err.message}`);
});

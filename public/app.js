const state = {
  items: [],
  matches: [],
  notifications: [],
  agentLogs: [],
  health: null,
  imageDataUrl: ''
};

const tabs = ['report', 'matches', 'browse', 'agents'];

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
    throw new Error(detail || 'Request failed');
  }
  return data;
}

async function refreshAll() {
  const [health, itemsRes, matchesRes, notifsRes, logsRes] = await Promise.all([
    api('/api/health'),
    api('/api/items'),
    api('/api/matches'),
    api('/api/notifications'),
    api('/api/agent-logs')
  ]);

  state.health = health;
  state.items = itemsRes.items;
  state.matches = matchesRes.matches;
  state.notifications = notifsRes.notifications;
  state.agentLogs = logsRes.logs;

  renderHeaderAndStats();
  renderMatches();
  renderItems();
  renderAgentsAndNotifications();
}

function renderHeaderAndStats() {
  const pill = document.getElementById('ai-status-pill');
  const live = state.health?.googleServices?.geminiConfigured;
  pill.textContent = live
    ? `Google Gemini Live (${state.health.googleServices.geminiModel})`
    : 'Google Gemini Ready (Fallback Mode)';
  pill.classList.toggle('live', Boolean(live));

  const unread = state.notifications.filter((n) => !n.read).length;
  document.getElementById('stat-total').textContent = String(state.health.stats.totalItems);
  document.getElementById('stat-matches').textContent = String(state.health.stats.matches);
  document.getElementById('stat-recovered').textContent = String(state.health.stats.recovered);
  document.getElementById('stat-alerts').textContent = String(unread);

  document.getElementById('badge-matches').textContent = String(state.matches.length);
  document.getElementById('badge-items').textContent = String(state.items.length);
  document.getElementById('badge-notifs').textContent = String(unread);
}

function renderItems() {
  const grid = document.getElementById('items-grid');
  grid.innerHTML = '';

  const typeFilter = document.getElementById('filter-type').value;
  const search = document.getElementById('filter-search').value.trim().toLowerCase();

  const filtered = state.items.filter((item) => {
    if (typeFilter && item.type !== typeFilter) return false;
    if (search) {
      const hay = `${item.title} ${item.description} ${item.location} ${item.color} ${item.category}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    grid.appendChild(el('p', { className: 'card', textContent: 'No items match your current filter.' }));
    return;
  }

  for (const item of filtered) {
    const card = el('article', { className: 'card item-card' }, [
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
      el('p', { className: 'field-hint', textContent: `Location: ${item.location} · ${new Date(item.timestamp).toLocaleString()}` }),
      el('a', {
        href: item.mapsUrl,
        target: '_blank',
        rel: 'noopener noreferrer',
        className: 'btn btn-ghost btn-sm',
        textContent: 'Open in Google Maps'
      })
    ]);
    grid.appendChild(card);
  }
}

function renderMatches() {
  const container = document.getElementById('matches-list');
  container.innerHTML = '';

  if (state.matches.length === 0) {
    container.appendChild(el('p', { className: 'card', textContent: 'No matches detected yet. Report a lost or found item to trigger the Matcher Agent.' }));
    return;
  }

  for (const match of state.matches) {
    const pct = Math.round(match.score * 100);
    const card = el('article', { className: 'card' });

    card.appendChild(
      el('div', { className: 'tag-row' }, [
        el('span', { className: 'tag tag-found', textContent: `${pct}% Match Confidence` }),
        el('span', { className: 'tag tag-status', textContent: match.status.replace('_', ' ') })
      ])
    );

    card.appendChild(el('p', { textContent: match.reasoning }));

    if (match.breakdown) {
      card.appendChild(
        el('div', { className: 'breakdown-list' }, [
          el('span', { className: 'tag', textContent: `Semantic ${Math.round(match.breakdown.semantic * 100)}%` }),
          el('span', { className: 'tag', textContent: `Spatial ${Math.round(match.breakdown.spatial * 100)}%` }),
          el('span', { className: 'tag', textContent: `Temporal ${Math.round(match.breakdown.temporal * 100)}%` }),
          el('span', { className: 'tag', textContent: `Attributes ${Math.round(match.breakdown.attribute * 100)}%` })
        ])
      );
    }

    card.appendChild(
      el('div', { className: 'match-pair' }, [
        el('div', { className: 'sub-box' }, [
          el('strong', { textContent: `Lost: ${match.lostItem?.title || match.lostItemId}` }),
          el('p', { className: 'field-hint', textContent: `${match.lostItem?.location || ''}` })
        ]),
        el('div', { className: 'sub-box' }, [
          el('strong', { textContent: `Found: ${match.foundItem?.title || match.foundItemId}` }),
          el('p', { className: 'field-hint', textContent: `${match.foundItem?.location || ''}` })
        ])
      ])
    );

    // Step A: Ownership Verification Form
    if (match.status === 'verifying' || match.status === 'needs_review') {
      const form = el('form', { className: 'sub-box stack-list' });
      form.appendChild(el('h3', { textContent: 'Ownership Verification Challenge' }));
      if (match.verificationResult?.feedback) {
        form.appendChild(el('p', { className: 'form-error', textContent: match.verificationResult.feedback }));
      }

      const inputs = [];
      (match.questions || []).forEach((q, idx) => {
        const inputId = `${match.id}-q-${idx}`;
        const input = el('input', {
          id: inputId,
          type: 'text',
          required: 'true',
          placeholder: q.hint || 'Your answer'
        });
        inputs.push(input);
        form.appendChild(
          el('div', { className: 'form-field' }, [
            el('label', { for: inputId, textContent: `${idx + 1}. ${q.question}` }),
            input
          ])
        );
      });

      form.appendChild(
        el('button', { type: 'submit', className: 'btn btn-primary', textContent: 'Verify Ownership' })
      );

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const answers = inputs.map((inp) => inp.value.trim());
          await api(`/api/matches/${encodeURIComponent(match.id)}/verify`, {
            method: 'POST',
            body: JSON.stringify({ answers })
          });
          showToast('Verification Agent evaluated your answers.');
          await refreshAll();
        } catch (err) {
          showToast(`Verification error: ${err.message}`);
        }
      });

      card.appendChild(form);
    }

    // Step B: Schedule Recovery Handoff
    if (match.status === 'verified') {
      const schedForm = el('form', { className: 'sub-box stack-list' });
      schedForm.appendChild(el('h3', { textContent: 'Verified! Schedule Safe Recovery Handoff' }));
      if (match.verificationResult?.feedback) {
        schedForm.appendChild(el('p', { className: 'field-hint', textContent: match.verificationResult.feedback }));
      }

      const locInput = el('input', {
        id: `${match.id}-loc`,
        type: 'text',
        required: 'true',
        value: match.suggestedHandoffSpots?.[0]?.name || 'Central Campus Lost & Found Office'
      });
      const defaultTime = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 16);
      const timeInput = el('input', {
        id: `${match.id}-time`,
        type: 'datetime-local',
        required: 'true',
        value: defaultTime
      });

      schedForm.appendChild(
        el('div', { className: 'form-field' }, [
          el('label', { for: `${match.id}-loc`, textContent: 'Safe Public Handoff Spot' }),
          locInput
        ])
      );
      schedForm.appendChild(
        el('div', { className: 'form-field' }, [
          el('label', { for: `${match.id}-time`, textContent: 'Pickup Date & Time' }),
          timeInput
        ])
      );
      schedForm.appendChild(
        el('button', { type: 'submit', className: 'btn btn-success', textContent: 'Schedule Handoff & Generate Pickup Code' })
      );

      schedForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await api(`/api/matches/${encodeURIComponent(match.id)}/schedule`, {
            method: 'POST',
            body: JSON.stringify({
              handoffLocation: locInput.value.trim(),
              scheduledTime: new Date(timeInput.value).toISOString()
            })
          });
          showToast('Recovery handoff scheduled and pickup code issued!');
          await refreshAll();
        } catch (err) {
          showToast(`Schedule error: ${err.message}`);
        }
      });

      card.appendChild(schedForm);
    }

    // Step C: Handoff Scheduled -> Confirm Pickup
    if (match.status === 'handoff_scheduled' && match.recovery) {
      const box = el('div', { className: 'sub-box stack-list' }, [
        el('h3', { textContent: 'Recovery Handoff Scheduled' }),
        el('p', {}, [
          'Pickup Code: ',
          el('span', { className: 'pickup-code', textContent: match.recovery.pickupCode })
        ]),
        el('p', {
          textContent: `Spot: ${match.recovery.handoffLocation} · ${new Date(match.recovery.scheduledTime).toLocaleString()}`
        }),
        el('div', { className: 'location-row' }, [
          el('a', {
            href: match.recovery.mapsUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
            className: 'btn btn-ghost btn-sm',
            textContent: 'Directions in Google Maps'
          }),
          el('button', {
            type: 'button',
            className: 'btn btn-success btn-sm',
            textContent: 'Confirm Item Recovered',
            onClick: async () => {
              await api(`/api/matches/${encodeURIComponent(match.id)}/recover`, { method: 'POST' });
              showToast('Item marked as RECOVERED!');
              await refreshAll();
            }
          })
        ])
      ]);
      card.appendChild(box);
    }

    if (match.status === 'recovered') {
      card.appendChild(
        el('div', { className: 'sub-box' }, [
          el('strong', { textContent: `Recovered! Pickup Code ${match.recovery?.pickupCode || ''} completed.` })
        ])
      );
    }

    container.appendChild(card);
  }
}

function renderAgentsAndNotifications() {
  const notifsEl = document.getElementById('notifications-list');
  notifsEl.innerHTML = '';

  if (state.notifications.length === 0) {
    notifsEl.appendChild(el('p', { className: 'card', textContent: 'No notifications yet.' }));
  } else {
    for (const n of state.notifications) {
      notifsEl.appendChild(
        el('article', { className: 'card' }, [
          el('div', { className: 'tag-row' }, [
            el('span', { className: 'tag tag-status', textContent: n.type }),
            el('span', { className: 'field-hint', textContent: n.recipientEmail })
          ]),
          el('h3', { textContent: n.title }),
          el('p', { textContent: n.message }),
          !n.read
            ? el('button', {
                type: 'button',
                className: 'btn btn-ghost btn-sm',
                textContent: 'Mark Read',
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

  document.getElementById('filter-type').addEventListener('change', renderItems);
  document.getElementById('filter-search').addEventListener('input', renderItems);

  // Toggle secretDetails field for Found items
  document.querySelectorAll('input[name="type"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      document.getElementById('secret-details-group').hidden = e.target.value !== 'found';
    });
  });

  // Default timestamp to current local time
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  document.getElementById('item-timestamp').value = now.toISOString().slice(0, 16);

  document.getElementById('preset-loc-btn').addEventListener('click', () => {
    document.getElementById('item-location').value = 'Central Library, 2nd Floor';
    document.getElementById('item-lat').value = '37.4275';
    document.getElementById('item-lng').value = '-122.1697';
  });

  document.getElementById('item-image').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      showToast('Image must be under 2 MB.');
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
      latitude: form.latitude.value ? Number(form.latitude.value) : null,
      longitude: form.longitude.value ? Number(form.longitude.value) : null,
      timestamp: new Date(form.timestamp.value).toISOString(),
      description: form.description.value,
      secretDetails: type === 'found' ? form.secretDetails.value : '',
      imageDataUrl: state.imageDataUrl,
      contactName: form.contactName.value,
      contactEmail: form.contactEmail.value
    };

    try {
      const result = await api('/api/items', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      form.reset();
      state.imageDataUrl = '';
      document.getElementById('image-preview-wrap').hidden = true;
      document.getElementById('secret-details-group').hidden = true;
      await refreshAll();

      if (result.matchesCreated.length > 0) {
        showToast(`AI Detective found ${result.matchesCreated.length} potential match(es)!`);
        switchTab('matches');
      } else {
        showToast('Item reported & analyzed by Vision Agent. Monitoring for matches.');
        switchTab('browse');
      }
    } catch (err) {
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    }
  });

  document.getElementById('reset-demo-btn').addEventListener('click', async () => {
    await api('/api/demo/reset', { method: 'POST' });
    await refreshAll();
    showToast('Demo dataset reset.');
  });
}

setupEventListeners();
refreshAll().catch((err) => {
  showToast(`Failed to load platform: ${err.message}`);
});

import { ack, fetchIncidents } from './api.js';
import { localTime } from './time.js';

const REFRESH_MS = 2000;

const $ = (id) => document.querySelector(`[data-testid="${id}"]`);
const list = $('incident-list');
const empty = $('empty');
const status = document.querySelector('#status');
const rows = new Map(); // incident id -> its <li>, kept across refreshes so an acked row stays acked

function cell(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function ackButton(id) {
  const button = cell('button', 'ack', 'Ack');
  button.type = 'button';
  button.dataset.testid = 'ack';
  button.setAttribute('aria-label', `Ack ${id}`);
  button.addEventListener('click', async () => {
    button.disabled = true;
    try {
      await ack(id);
      const mark = cell('span', 'acked', 'acked');
      mark.dataset.testid = 'acked';
      button.replaceWith(mark);
      rows.get(id)?.classList.add('is-acked');
    } catch (error) {
      console.error(error);
      button.disabled = false;
      button.textContent = 'Not sent, retry';
    }
  });
  return button;
}

function createRow(incident) {
  const li = cell('li', `row ${incident.severity}`, '');
  li.dataset.testid = 'incident-row';
  li.dataset.id = incident.id;
  const time = cell('time', '', localTime(incident.openedAt));
  time.dateTime = incident.openedAt;
  li.append(
    cell('span', 'id', incident.id),
    cell('span', 'sev', incident.severity),
    cell('span', 'what', `${incident.service} · ${incident.region} · ${incident.summary}`),
    time,
    ackButton(incident.id),
  );
  return li;
}

/** Puts the rows in the API's order: newest first (R1). */
function render(incidents) {
  const current = new Set(incidents.map((i) => i.id));
  for (const [id, li] of rows) {
    if (current.has(id)) continue;
    li.remove();
    rows.delete(id);
  }
  incidents.forEach((incident, index) => {
    if (!rows.has(incident.id)) rows.set(incident.id, createRow(incident));
    const li = rows.get(incident.id);
    if (list.children[index] !== li) list.insertBefore(li, list.children[index] ?? null);
  });
  empty.hidden = incidents.length > 0;
}

async function refresh() {
  const started = Date.now();
  try {
    const page = await fetchIncidents();
    render(page.incidents);
    $('loader')?.remove();
    status.textContent = '';
  } catch (error) {
    console.error(error);
    status.textContent = 'Not current: the last refresh failed. Trying again.';
  }
  setTimeout(refresh, Math.max(0, REFRESH_MS - (Date.now() - started)));
}

$('build-sha').textContent = document.querySelector('meta[name="build"]').content;
refresh();

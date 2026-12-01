import { send } from '../shared/send';
import type { Result } from '../shared/messages';

const checkbox = document.querySelector<HTMLInputElement>('#enabled');
const statusEl = document.querySelector<HTMLParagraphElement>('#status');

function render(result: Result): void {
  if (!checkbox || !statusEl) return;
  if (!result.ok || !result.status) {
    statusEl.dataset.state = 'error';
    statusEl.textContent = result.ok ? 'No status' : `Error: ${result.error}`;
    return;
  }
  const { enabled } = result.status;
  checkbox.checked = enabled;
  checkbox.disabled = false;
  statusEl.dataset.state = enabled ? 'on' : 'off';
  statusEl.textContent = enabled ? 'On — watching this tab locally.' : 'Off — Clippy is asleep.';
}

checkbox?.addEventListener('change', () => {
  checkbox.disabled = true;
  void send({ type: 'setEnabled', enabled: checkbox.checked }).then(render);
});

void send({ type: 'getStatus' }).then(render);

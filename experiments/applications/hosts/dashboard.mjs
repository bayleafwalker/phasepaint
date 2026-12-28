import { mountPlayer } from './shared-player.mjs';

const root = document.querySelector('[data-player]');
try {
  await mountPlayer(root, { node: true });
} catch (error) {
  root.dataset.ready = 'error';
  root.querySelector('[data-status]').textContent = `North Mole unavailable: ${error.message}`;
}

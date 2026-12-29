import './styles.css';
import { createStore } from './data/store';
import { chromColor, createEngine } from './engine';
import { createUI } from './ui';
import { useDyes } from './ui/color';
import { h } from './ui/dom';

const boot = document.getElementById('boot')!;
const title = document.getElementById('boot-title')!, text = document.getElementById('boot-text')!;

function hasWebGL(): boolean {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}
function fail(head: string, body: string): void {
  boot.classList.remove('gone');
  boot.setAttribute('role', 'alert');
  boot.querySelector('svg')?.remove();
  title.textContent = head;
  text.textContent = body;
  if (!boot.querySelector('button')) boot.append(h('button', { type: 'button', class: 'btn btn-main', onclick: () => location.reload() }, 'Try again'));
}

async function start(): Promise<void> {
  if (!hasWebGL()) {
    fail('Your browser cannot draw this', 'Unravel needs WebGL 2 for its 3D yarn. Try a recent version of Chrome, Firefox, Safari or Edge, or turn on hardware acceleration.');
    return;
  }
  let store;
  try { store = await createStore(); } catch (e) {
    console.error(e);
    fail('The thread snapped', 'The genome data did not load. Check your connection and try again.');
    return;
  }
  try {
    useDyes(chromColor);
    const engine = createEngine(document.getElementById('stage')!, store);
    createUI(document.getElementById('ui')!, store, engine);
  } catch (e) {
    console.error(e);
    fail('Something came loose', 'The 3D view could not start. Trying again often helps.');
    return;
  }
  // let the first frame land before lifting the cover
  requestAnimationFrame(() => requestAnimationFrame(() => boot.classList.add('gone')));
}
void start();

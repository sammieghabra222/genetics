import '../styles.css';
import { createUI } from './index';
import { mockEngine, mockStore } from './mock';
// dev-ui.html?engine uses the real engine on the mock data
const stage = document.getElementById('stage')!;
const engine = location.search.includes('engine') ? (await import('../engine')).createEngine(stage, mockStore) : mockEngine(stage);
createUI(document.getElementById('ui')!, mockStore, engine);

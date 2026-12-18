import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import { createRoot } from 'react-dom/client';
import { WorldMap } from './map/map';
import { Controls } from './page/Controls';
import './page/page.css';

const controls = createRoot(document.getElementById('controls')!);
try {
  const map = new WorldMap(document.getElementById('map') as HTMLCanvasElement);
  controls.render(<Controls map={map} />);
} catch (e) {
  controls.render(<div className="panel message" role="alert">
    The map can't be shown: {e instanceof Error ? e.message : String(e)}
  </div>);
}

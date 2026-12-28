import { createRoot } from 'react-dom/client';
import App from './App';
import {loadCatalog} from './datasets';
import { prepareIsolation } from './isolation';
void prepareIsolation().then(async () => {
  createRoot(document.getElementById('root')!).render(<App loadDefaultExample/>);
  void loadCatalog().catch(()=>{});
});
import './cad/cad.css';
import './cad/dialogs.css';
import './cad/print.css';

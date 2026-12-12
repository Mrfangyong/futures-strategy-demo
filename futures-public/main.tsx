import {createRoot} from 'react-dom/client';
import FuturesDemo from '../app/futures-demo';
import './base.css';

createRoot(document.getElementById('root')!).render(<FuturesDemo standalone/>);

import './ui/styles.css';
import { Setup } from './ui/setup.ts';

void new Setup(document.getElementById('app') as HTMLElement).start();

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import './index.css'
import "./night-workshop.css";
import "./landscape.css";
import "./paddock.css";
import "./event-select.css";
import "./race-result.css";
import "./player-hub.css";
import "./race-shell.css";
import "./reward-puzzle.css";
import "./season.css";
import "./dispatch.css";
import "./season-career.css";
import "./instruments.css";
import App from './App.tsx'
import { stagingBase } from './staging'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={stagingBase}>
      <App />
    </BrowserRouter>
  </StrictMode>,
)

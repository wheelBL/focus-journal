import { desktopPlatform } from './platform';
import './platform.css';
import './feature-styles';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { deferredModule } from './DeferredModule';
import './styles.css';
import './responsive.css';
import './design-tokens.css';
import './workbench.css';
import './journal-style.css';
import './journal-themes.css';
import './appearance-layout.css';
import './motion.css';
import './workspace-polish.css';
import './focus-surfaces.css';
import './workspace-type.css';
import './task-list.css';
import './sidebar.css';
import './control-consistency.css';
import { initializeAppearance } from './appearance';
initializeAppearance();
document.documentElement.dataset.platform = desktopPlatform();
document.body.classList.add('journal-style');
document.body.dataset.panel = new URLSearchParams(window.location.search).get('panel') ?? 'main';
const capture = new URLSearchParams(window.location.search).get('panel') === 'capture';
const reminder = new URLSearchParams(window.location.search).get('panel') === 'reminder';
const floating = new URLSearchParams(window.location.search).get('panel') === 'floating-timer';
// Auxiliary windows load their own renderer without parsing the full main workspace.
const Panel = floating
  ? deferredModule('悬浮计时', () => import('./FloatingTimerPanel'))
  : reminder
    ? deferredModule('提醒', () => import('./ReminderPanel'))
    : capture
      ? deferredModule('快速记录', () => import('./CapturePanel'))
      : deferredModule('工作区', () => import('./App.tsx'));
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);

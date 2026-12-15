import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import QuickCaptureWindow, { isQuickCaptureWindow } from './modules/quick-capture/QuickCaptureWindow';
import './styles/tokens.css';
import './styles/ui.css';

// 独立快速录入小窗（B1）：Rust 以 index.html?window=quick-capture 创建，见 ipc open_quick_capture
const Root = isQuickCaptureWindow() ? QuickCaptureWindow : App;

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);

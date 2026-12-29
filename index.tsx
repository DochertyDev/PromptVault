import { ClipboardProvider } from './components/CopyButton';
import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/app.css';
import 'highlight.js/styles/github-dark.css';
import App from './App';
import './styles/markdown.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <ClipboardProvider><App /></ClipboardProvider>
  </React.StrictMode>
);
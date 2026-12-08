import React from 'react';
import i18n from './counterTranslations';
import { renderToStaticMarkup } from 'react-dom/server';
import { CounterReceipt } from './CounterReceipt';
import type { Snapshot, Entry } from './counterJournal';

export function printReceipt(s: Snapshot, e: Entry) {
  document.querySelector('iframe[data-counter-print]')?.remove();
  const frame = document.createElement('iframe');
  frame.dataset.counterPrint = 'true';
  frame.title = i18n.t('offlineCounter.printable');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0';
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
  };
  frame.srcdoc =
    '<!doctype html><html><head><meta charset="utf-8"><title>Kirana counter receipt</title><style>body{font:12px system-ui;color:#111}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:3px}small{display:block}@page{margin:7mm}</style></head><body>' +
    renderToStaticMarkup(<CounterReceipt s={s} e={e} />) +
    '</body></html>';
  document.body.appendChild(frame);
}

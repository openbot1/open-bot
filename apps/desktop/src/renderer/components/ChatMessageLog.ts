import React, { type ReactNode } from 'react';

export function ChatMessageLog({ ariaLabel, children }: { ariaLabel: string; children: ReactNode }) {
  return React.createElement('div', {
    className: 'chat-message-log',
    role: 'log',
    'aria-live': 'polite',
    'aria-relevant': 'additions',
    'aria-label': ariaLabel,
  }, children);
}

export function ChatStreamStatus({ status, runSeconds, thinkingLabel, toolWorkingLabel, elapsedLabel }: {
  status: 'idle' | 'thinking' | 'tool';
  runSeconds: number;
  thinkingLabel: string;
  toolWorkingLabel: string;
  elapsedLabel: (seconds: number) => string;
}) {
  const children = status === 'idle' ? [] : [
    React.createElement('span', { className: 'spinner', 'aria-hidden': true, key: 'spinner' }),
    React.createElement('span', { key: 'label' }, status === 'thinking' ? thinkingLabel : toolWorkingLabel),
    ...(runSeconds > 0 ? [React.createElement('span', { 'aria-hidden': true, key: 'elapsed' }, '· ' + elapsedLabel(runSeconds))] : []),
  ];
  return React.createElement('div', {
    className: 'status-line',
    role: 'status',
    'aria-live': 'polite',
    'aria-atomic': 'true',
    'data-testid': 'stream-status',
  }, ...children);
}

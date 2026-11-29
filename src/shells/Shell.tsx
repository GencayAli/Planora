import React from 'react';
import { useApp } from '../state/AppState';
import { ElegantShell } from './ElegantShell';
import { MinimalShell } from './MinimalShell';
import { WorkspaceShell } from './WorkspaceShell';

/** Tasarım yalnızca burada seçilir; rotalar ve veri her tasarımda aynıdır (FR-DES-03). */
export function Shell({ children }: { children: React.ReactNode }) {
  const { settings } = useApp();
  if (settings.design === 'elegant') return <ElegantShell>{children}</ElegantShell>;
  if (settings.design === 'workspace') return <WorkspaceShell>{children}</WorkspaceShell>;
  return <MinimalShell>{children}</MinimalShell>;
}

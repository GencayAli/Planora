import { useEffect, useRef, useState, useSyncExternalStore, type ChangeEvent } from 'react';

import { translate, type Key } from '../../src/core/i18n';
import type { Lang } from '../../src/core/types';
import { DESIGN_IDS } from '../../src/features/settings/domain/design';
import { useDesignSelection } from '../../src/features/settings/presentation/DesignProvider';
import { prototypeTokens } from '../../src/prototype/tokens';
import { featureDatabase } from '../../src/storage/feature-database';
import { createBackupOnlyController, type Phase } from './backup-only-controller';
import { backupErrorText } from './backup-error-copy';
import { addOneByteToFixture, prepareExactFiveMiB } from './size-fixture';

const designNames = {
  'modern-minimal': 'Modern Minimal',
  'elegant-planner': 'Elegant Planner',
  'digital-workspace': 'Digital Workspace',
};
const palettes = {
  'modern-minimal': prototypeTokens.modern,
  'elegant-planner': prototypeTokens.planner,
  'digital-workspace': prototypeTokens.workspace,
};
const phaseKeys: Record<Phase, Key> = {
  idle: 'backupIdle',
  generating: 'backupGenerating',
  generated: 'backupGenerated',
  'download-requested': 'backupRequested',
  'awaiting-selection': 'backupAwaiting',
  verifying: 'backupVerifying',
  verified: 'backupVerified',
  'verification-failed': 'backupFailure',
  'selection-cancelled': 'backupCancelled',
  'download-failed': 'backupDownloadFailure',
  'size-exceeded': 'backupSizeFailure',
  'generation-failed': 'backupGenerationFailure',
  inspecting: 'backupVerifying',
  inspected: 'backupInspected',
};
const datasetKeys = [
  ['calendarAppointments', 'backupDatasetCalendar'],
  ['notesNotebooks', 'backupDatasetNotebooks'],
  ['notesSections', 'backupDatasetSections'],
  ['notesPages', 'backupDatasetPages'],
  ['tasksItems', 'backupDatasetTasks'],
] as const;

export default function BackupVerificationScreen() {
  const { design, selectDesign, ready } = useDesignSelection();
  const [lang, setLang] = useState<Lang>('en');
  const [sampleStatus, setSampleStatus] = useState<Key | null>(null);
  const [sampleBusy, setSampleBusy] = useState(false);
  const [resultFocused, setResultFocused] = useState(false);
  const [controller] = useState(createBackupOnlyController);
  const snapshot = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const verifyInput = useRef<HTMLInputElement>(null);
  const inspectInput = useRef<HTMLInputElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  const t = (key: Key) => translate(lang, key);
  const palette = palettes[design];
  useEffect(() => {
    const previousOverflowY = document.body.style.overflowY;
    document.body.style.overflowY = 'auto';
    return () => {
      document.body.style.overflowY = previousOverflowY;
    };
  }, []);
  useEffect(() => {
    const cancel = () => controller.cancelSelection();
    const verify = verifyInput.current;
    const inspect = inspectInput.current;
    verify?.addEventListener('cancel', cancel);
    inspect?.addEventListener('cancel', cancel);
    return () => {
      verify?.removeEventListener('cancel', cancel);
      inspect?.removeEventListener('cancel', cancel);
    };
  }, [controller]);
  useEffect(() => {
    if (!snapshot.result) return;
    const frame = requestAnimationFrame(() => {
      resultRef.current?.focus();
      resultRef.current?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [snapshot.result]);
  if (!ready) return null;
  const button = (label: string, action: () => void, disabled = false, testId?: string) => (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled || snapshot.busy || sampleBusy}
      onClick={action}
      style={{
        minHeight: 44,
        padding: '9px 14px',
        borderRadius: design === 'elegant-planner' ? 3 : 10,
        border: `1px solid ${palette.accent}`,
        background: disabled ? palette.surface : palette.accent,
        color: disabled ? palette.muted : '#fff',
        cursor: disabled ? 'default' : 'pointer',
        font: 'inherit',
      }}
    >
      {label}
    </button>
  );
  const picker = (kind: 'verify' | 'inspect') => {
    if (kind === 'verify') {
      controller.awaitSelection();
      verifyInput.current?.click();
    } else {
      controller.awaitInspection();
      inspectInput.current?.click();
    }
  };
  const readFile = (kind: 'verify' | 'inspect', event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      controller.cancelSelection();
      return;
    }
    if (kind === 'verify') void controller.verify(file);
    else void controller.inspect(file);
  };
  const addSyntheticTask = async () => {
    setSampleBusy(true);
    setSampleStatus(null);
    try {
      const now = Date.now();
      await featureDatabase.run((db) =>
        db.runAsync(
          `INSERT INTO tasks_items
           (id,title,description,profile_key,due_local_date,priority,completed_at_utc_ms,
            sort_order,created_at_utc_ms,modified_at_utc_ms,revision,deleted_at_utc_ms)
           VALUES (?, 'Synthetic backup check', 'Synthetic data only', 'personal', NULL, 0, NULL,
                   0, ?, ?, 1, NULL)`,
          crypto.randomUUID(),
          now,
          now,
        ),
      );
      setSampleStatus('backupSampleDone');
    } catch {
      setSampleStatus('backupErrorSample');
    } finally {
      setSampleBusy(false);
    }
  };
  const prepareSize = async (plusOne: boolean) => {
    setSampleBusy(true);
    setSampleStatus(null);
    try {
      if (plusOne) await addOneByteToFixture();
      else await prepareExactFiveMiB();
      setSampleStatus(plusOne ? 'backupPlusOneDone' : 'backupExactDone');
    } catch {
      setSampleStatus('backupErrorSample');
    } finally {
      setSampleBusy(false);
    }
  };
  return (
    <main
      style={{
        minHeight: '100vh',
        width: '100%',
        minWidth: 0,
        boxSizing: 'border-box',
        padding: 'clamp(16px, 4vw, 40px)',
        background: palette.background,
        color: palette.ink,
        fontFamily: design === 'elegant-planner' ? 'Georgia, serif' : 'system-ui, sans-serif',
      }}
    >
      <div
        style={{
          maxWidth: design === 'digital-workspace' ? 1040 : 760,
          minWidth: 0,
          margin: '0 auto',
          display: 'grid',
          gap: 20,
        }}
      >
        <header>
          <strong>Planora</strong>
          <h1 style={{ marginBottom: 8 }}>
            {t('settings')} · {t('backupTitle')}
          </h1>
          <p>{t('backupLocal')}</p>
          <p>{t('backupSize')}</p>
        </header>
        <section aria-label={t('appearance')} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {DESIGN_IDS.map((id) => (
            <button
              type="button"
              key={id}
              data-testid={`design-${id}`}
              aria-pressed={design === id}
              onClick={() => void selectDesign(id)}
              style={{
                minHeight: 44,
                border: `2px solid ${design === id ? palette.accent : palette.line}`,
                background: palette.surface,
                color: palette.ink,
                borderRadius: 6,
                padding: '8px 12px',
                font: 'inherit',
              }}
            >
              {designNames[id]}
            </button>
          ))}
          <select
            aria-label={t('language')}
            value={lang}
            onChange={(event) => setLang(event.target.value as Lang)}
            style={{ minHeight: 44, padding: 8, font: 'inherit' }}
          >
            <option value="en">English</option>
            <option value="de">Deutsch</option>
            <option value="tr">Türkçe</option>
          </select>
        </section>
        <section
          style={{
            background: palette.surface,
            minWidth: 0,
            border: `1px solid ${palette.line}`,
            borderRadius: design === 'elegant-planner' ? 3 : 14,
            padding: 20,
            display: 'grid',
            gap: 16,
          }}
        >
          <h2 style={{ margin: 0 }}>{t('backupTitle')}</h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {button(t('backupSample'), () => void addSyntheticTask(), false, 'backup-sample')}
            {button(t('backupExact'), () => void prepareSize(false), false, 'backup-exact')}
            {button(t('backupPlusOne'), () => void prepareSize(true), false, 'backup-plus-one')}
            {button(t('backupCreate'), () => void controller.generate(), false, 'backup-create')}
            {button(
              t('backupDownload'),
              () => controller.download(),
              !controller.hasGenerated(),
              'backup-download',
            )}
            {button(
              t('backupVerify'),
              () => picker('verify'),
              !controller.hasGenerated() || !snapshot.requestedFilename,
              'backup-verify',
            )}
            {button(t('backupInspect'), () => picker('inspect'), false, 'backup-inspect')}
          </div>
          {sampleStatus && (
            <p role="status" data-testid="backup-sample-status">
              {t(sampleStatus)}
            </p>
          )}
          <input
            ref={verifyInput}
            data-testid="backup-verify-file"
            aria-label={t('backupVerify')}
            type="file"
            accept=".json,application/json"
            onChange={(event) => readFile('verify', event)}
            style={{ display: 'none' }}
          />
          <input
            ref={inspectInput}
            data-testid="backup-inspect-file"
            aria-label={t('backupInspect')}
            type="file"
            accept=".json,application/json"
            onChange={(event) => readFile('inspect', event)}
            style={{ display: 'none' }}
          />
          <div
            role="status"
            aria-live="polite"
            data-testid="backup-status"
            data-phase={snapshot.phase}
          >
            <strong>{t(phaseKeys[snapshot.phase])}</strong>
            {snapshot.error && (
              <p style={{ color: '#b3261e' }}>{backupErrorText(lang, snapshot.error)}</p>
            )}
            {snapshot.generatedBytes !== null && snapshot.phase !== 'inspected' && (
              <p>
                {t('backupBytes')}: {snapshot.generatedBytes.toLocaleString(lang)}{' '}
                {t('backupByteUnit')}
              </p>
            )}
            {snapshot.requestedFilename && snapshot.phase !== 'inspected' && (
              <p>
                {t('backupCurrentRequest')}: {snapshot.requestedFilename}
              </p>
            )}
            {snapshot.requestedFilename &&
              snapshot.phase !== 'verified' &&
              snapshot.phase !== 'inspected' && <p>{t('backupUnverified')}</p>}
          </div>
          {snapshot.phase === 'awaiting-selection' &&
            button(t('backupCancel'), () => controller.cancelSelection(), false, 'backup-cancel')}
          {snapshot.result && (
            <div
              ref={resultRef}
              tabIndex={-1}
              onFocus={() => setResultFocused(true)}
              onBlur={() => setResultFocused(false)}
              role="region"
              aria-label={
                snapshot.result.kind === 'generated'
                  ? t('backupReadbackDetails')
                  : t('backupInspectionDetails')
              }
              data-testid="backup-result"
              data-kind={snapshot.result.kind}
              style={{
                border: `2px solid ${palette.accent}`,
                borderRadius: 8,
                padding: 16,
                outline: resultFocused ? `3px solid ${palette.accent}` : undefined,
                outlineOffset: 3,
                scrollMarginTop: 16,
              }}
            >
              <h3>
                {t(
                  snapshot.result.kind === 'generated'
                    ? 'backupReadbackDetails'
                    : 'backupInspectionDetails',
                )}
              </h3>
              <p>
                {t(snapshot.result.kind === 'generated' ? 'backupVerified' : 'backupInspected')}
              </p>
              <dl
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 2fr)',
                  columnGap: 16,
                  rowGap: 8,
                }}
              >
                <dt>{t('backupFile')}</dt>
                <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {snapshot.result.filename}
                </dd>
                <dt>{t('backupBytes')}</dt>
                <dd style={{ margin: 0, minWidth: 0 }}>
                  {snapshot.result.preview.backupBytes.toLocaleString(lang)} {t('backupByteUnit')}
                </dd>
                <dt>{t('backupCreated')}</dt>
                <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {snapshot.result.preview.createdAtUtcIso ??
                    String(snapshot.result.preview.createdAtUtcMs)}
                </dd>
                <dt>{t('backupFormat')}</dt>
                <dd style={{ margin: 0, minWidth: 0 }}>{snapshot.result.preview.formatVersion}</dd>
                <dt>{t('backupSchema')}</dt>
                <dd style={{ margin: 0, minWidth: 0 }}>
                  {snapshot.result.preview.sourceSchemaVersion}
                </dd>
                <dt>{t('backupCounts')}</dt>
                <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {datasetKeys
                    .map(([name, key]) => `${t(key)}: ${snapshot.result!.preview.counts[name]}`)
                    .join(' · ')}
                </dd>
                <dt>{t('backupIntegrity')}</dt>
                <dd style={{ margin: 0, minWidth: 0 }}>
                  {snapshot.result.preview.integrityVerified ? 'SHA-256 ✓' : '—'}
                </dd>
                <dt>{t('backupSha')}</dt>
                <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>
                  {snapshot.result.sha256}
                </dd>
              </dl>
              <p>{t('backupCompatible')}</p>
            </div>
          )}
          <p>{t('backupExisting')}</p>
        </section>
      </div>
    </main>
  );
}

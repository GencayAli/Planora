import { translate, type Key } from '../../src/core/i18n';
import type { Lang } from '../../src/core/types';
import type { BackupErrorCode } from './backup-only-controller';

const errorKeys: Record<BackupErrorCode, Key> = {
  size: 'backupErrorSize',
  generation: 'backupErrorGeneration',
  download: 'backupErrorDownload',
  read: 'backupErrorRead',
  invalid: 'backupErrorInvalid',
  mismatch: 'backupErrorMismatch',
  integrity: 'backupErrorIntegrity',
};

export function backupErrorText(lang: Lang, code: BackupErrorCode): string {
  return translate(lang, errorKeys[code]);
}

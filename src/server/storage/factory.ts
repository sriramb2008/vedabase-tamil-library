import type { AppConfig } from '../config';
import { GitHubPrivateStorage, LocalPrivateStorage, type StorageAdapter } from './index';

export function createStorageAdapter(config: AppConfig): StorageAdapter {
  if (config.storageDriver === 'github-private') {
    if (!config.github) {
      throw new Error('GitHub storage selected but not configured');
    }
    return new GitHubPrivateStorage(config.github);
  }
  return new LocalPrivateStorage(config.storageDir);
}

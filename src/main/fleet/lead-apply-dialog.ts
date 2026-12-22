import type { BrowserWindow, MessageBoxOptions } from 'electron';
import type { LeadOpenTask } from '../../fleet-lead';
import { nativeText } from '../native-text';
import type { PreparedApply } from './lead-git';

type Owner = Pick<BrowserWindow, 'isDestroyed' | 'isVisible' | 'isFocused' | 'isMinimized'>;

/** The last step before the owner's branch changes. A native prompt: no page, phone request or lead decision can answer it. */
export function leadApplyDialog<T extends Owner>(getWindow: () => T | undefined, show: (owner: T, options: MessageBoxOptions) => Promise<{ response: number }>) {
  return async (review: PreparedApply, tested: 'passed' | 'off', open: LeadOpenTask[] = []) => {
    const owner = getWindow();
    if (!owner || owner.isDestroyed() || !owner.isVisible() || !owner.isFocused() || owner.isMinimized()) return false;
    const names = review.files.slice(0, 8).map(file => file.path);
    const result = await show(owner, {
      type: 'warning', noLink: true, title: nativeText('Apply Fleet work'),
      message: nativeText('Change your branch {0}?', review.branch),
      detail: nativeText('{0} files will change in your project folder. Nothing is pushed.', String(review.files.length)) + '\n'
        + nativeText(tested === 'passed' ? 'Your checks passed on this exact result.' : 'This result has not been tested.') + '\n'
        + (tested === 'passed' && review.touched?.length ? nativeText('This work also changed files those checks rely on: {0}', review.touched.slice(0, 5).join(', ') + (review.touched.length > 5 ? '…' : '')) + '\n' : '')
        + (open.length ? nativeText('Unfinished or out-of-date tasks: {0}', open.map(item => item.task).join(', ')) + '\n' : '') + '\n' + names.join('\n')
        + (review.files.length > names.length ? '\n…' : '') + '\n\n' + review.from.slice(0, 12) + ' → ' + review.to.slice(0, 12),
      buttons: [nativeText('Cancel'), nativeText('Apply to my branch')], defaultId: 0, cancelId: 0,
    });
    return result.response === 1 && getWindow() === owner && !owner.isDestroyed() && owner.isVisible() && !owner.isMinimized();
  };
}

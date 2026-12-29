import {
  ForgeMessages, askConfirm, askSaveChanges, askText, notifyError, notifyInfo, NOTICE_LIFETIME,
} from '@apps/forge/messages/ForgeMessages';

describe('ForgeMessages', () => {
  let detach: () => void;

  beforeEach(() => {
    jest.useFakeTimers();
    detach = ForgeMessages.attachHost();
  });

  afterEach(() => {
    ForgeMessages.getNotices().slice().forEach((notice) => ForgeMessages.dismiss(notice.id));
    detach();
    jest.useRealTimers();
  });

  const texts = () => ForgeMessages.getNotices().map((notice) => notice.text);

  test('a notice goes by itself, an error waits to be closed', () => {
    notifyInfo('copied');
    notifyError('disk full');
    jest.advanceTimersByTime(NOTICE_LIFETIME);
    expect(texts()).toEqual(['disk full']);
  });

  test('a repeated notice shows once, and errors outlast notices when there is no room', () => {
    notifyError('first');
    notifyError('first');
    expect(texts()).toEqual(['first']);
    ['a', 'b', 'c', 'd'].forEach((text) => notifyInfo(text));
    expect(texts()).toEqual(['first', 'b', 'c', 'd']);
  });

  test('questions are asked one at a time and answered in order', async () => {
    const first = askConfirm({ title: 'One?', confirmLabel: 'Yes' });
    const second = askSaveChanges({ title: 'Two?' });
    expect(ForgeMessages.getQuestion()?.title).toBe('One?');
    ForgeMessages.getQuestion()?.answer('ok');
    expect(await first).toBe(true);
    ForgeMessages.getQuestion()?.answer('save');
    expect(await second).toBe('save');
    expect(ForgeMessages.getQuestion()).toBeUndefined();
  });

  test('dismissing a question never counts as yes', async () => {
    const asked = [askConfirm({ title: '?', confirmLabel: 'Delete' }), askSaveChanges({ title: '?' }), askText({ title: '?', label: 'Name' })];
    asked.forEach(() => ForgeMessages.getQuestion()?.answer());
    expect(await Promise.all(asked)).toEqual([false, 'cancel', undefined]);
  });

  test('without the shell on screen the browser asks instead', async () => {
    detach();
    const confirm = jest.fn(() => true);
    const alert = jest.fn();
    Object.assign(window, { confirm, alert });
    expect(await askConfirm({ title: 'Overwrite?', confirmLabel: 'Overwrite' })).toBe(true);
    notifyError('no');
    expect(confirm).toHaveBeenCalledWith('Overwrite?');
    expect(alert).toHaveBeenCalledWith('no');
    detach = ForgeMessages.attachHost();
  });
});

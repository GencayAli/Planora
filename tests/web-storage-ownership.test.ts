import { createStorageOwnershipController } from '../src/storage/web-storage-ownership';

const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('web storage ownership controller', () => {
  it('waits for exclusive ownership, starts once, and never releases while the page is active', async () => {
    const controller = createStorageOwnershipController();
    let acquire!: () => void;
    let settled = false;
    const request = jest.fn(async (hold: () => Promise<never>) => {
      await new Promise<void>((resolve) => {
        acquire = resolve;
      });
      await hold();
      settled = true;
    });

    controller.start(request);
    controller.start(request);
    expect(controller.getSnapshot()).toBe('waiting');
    expect(request).toHaveBeenCalledTimes(1);

    acquire();
    await nextTurn();
    expect(controller.getSnapshot()).toBe('owned');
    expect(settled).toBe(false);
  });

  it('fails closed when Web Locks are unavailable or acquisition rejects', async () => {
    const unavailable = createStorageOwnershipController();
    unavailable.start(undefined);
    expect(unavailable.getSnapshot()).toBe('unavailable');

    const rejected = createStorageOwnershipController();
    rejected.start(() => Promise.reject(new Error('lock rejected')));
    await nextTurn();
    expect(rejected.getSnapshot()).toBe('failed');
  });

  it('notifies listeners and fails closed if a lock request unexpectedly settles', async () => {
    const controller = createStorageOwnershipController();
    const states: string[] = [];
    const unsubscribe = controller.subscribe(() => states.push(controller.getSnapshot()));
    controller.start(async (hold) => {
      void hold();
    });
    await nextTurn();
    expect(states).toEqual(['owned', 'failed']);
    unsubscribe();
  });
});

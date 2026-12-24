// Makes sure the latest change always reaches storage, one save at a time.
export function createSaver({ write, onStatus, delay = 250 }) {
  let dirty = false, running = null, timer = 0, stopped = false;

  async function run() {
    try {
      while (dirty && !stopped) {
        dirty = false;
        await write(() => stopped);
      }
      if (!stopped) onStatus('saved');
    } catch (err) {
      dirty = true;
      if (!stopped) onStatus('failed', err);
    }
  }

  const saver = {
    get pending() { return dirty || !!running; },
    soon() {
      dirty = true;
      if (stopped) return;
      onStatus('saving');
      clearTimeout(timer);
      timer = setTimeout(saver.now, delay);
    },
    now() {
      clearTimeout(timer);
      if (!running && dirty) running = run().finally(() => { running = null; });
      return running ?? Promise.resolve();
    },
    /** Never write again, e.g. because another tab has newer writing. */
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
  return saver;
}

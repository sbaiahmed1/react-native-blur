describe('warnOnce', () => {
  let warn: jest.SpyInstance;
  let worker: string | undefined;

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    worker = process.env.JEST_WORKER_ID;
  });

  afterEach(() => {
    warn.mockRestore();
    process.env.JEST_WORKER_ID = worker;
  });

  // Loads the module fresh, since it remembers the keys it already warned about.
  const load = (): typeof import('../warnOnce').warnOnce => {
    let warnOnce!: typeof import('../warnOnce').warnOnce;
    jest.isolateModules(() => {
      warnOnce = require('../warnOnce').warnOnce;
    });
    return warnOnce;
  };

  it('warns once per key', () => {
    delete process.env.JEST_WORKER_ID;
    const warnOnce = load();
    warnOnce('a', 'first');
    warnOnce('a', 'again');
    warnOnce('b', 'second');
    expect(warn.mock.calls).toEqual([['first'], ['second']]);
  });

  it('does not throw where __DEV__ is not defined', () => {
    delete process.env.JEST_WORKER_ID;
    const g = globalThis as { __DEV__?: boolean };
    const dev = g.__DEV__;
    delete g.__DEV__;
    try {
      const warnOnce = load();
      expect(() => warnOnce('a', 'first')).not.toThrow();
    } finally {
      g.__DEV__ = dev;
    }
  });

  it('stays quiet under Jest', () => {
    const warnOnce = load();
    warnOnce('a', 'first');
    expect(warn).not.toHaveBeenCalled();
  });

  it('BlurSwitch warns that it is deprecated', () => {
    delete process.env.JEST_WORKER_ID;
    jest.isolateModules(() => {
      const React = require('react');
      const { act, create } = require('react-test-renderer');
      const { BlurSwitch } = require('../BlurSwitch');
      (
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
      ).IS_REACT_ACT_ENVIRONMENT = true;
      let tree: { unmount: () => void } | undefined;
      act(() => {
        tree = create(React.createElement(BlurSwitch, { value: false }));
      });
      act(() => tree?.unmount());
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('BlurSwitch is deprecated');
    expect(warn.mock.calls[0][0]).toContain("React Native's Switch");
  });
});

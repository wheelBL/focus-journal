export const SECURE_WEB_PREFERENCES = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
} as const;

type PermissionSession = {
  setPermissionRequestHandler?: (
    handler: (
      webContents: unknown,
      permission: string,
      callback: (granted: boolean) => void,
    ) => void,
  ) => void;
  setPermissionCheckHandler?: (handler: () => boolean) => void;
};

type GuardedWindow = {
  webContents: {
    setWindowOpenHandler: (handler: () => { action: 'deny' }) => void;
    on: (
      event: 'will-navigate',
      listener: (event: { preventDefault: () => void }) => void,
    ) => unknown;
  };
};

export function hardenSessionPermissions(
  targetSession: PermissionSession | null | undefined,
): void {
  targetSession?.setPermissionRequestHandler?.((_webContents, _permission, callback) =>
    callback(false),
  );
  targetSession?.setPermissionCheckHandler?.(() => false);
}

export function attachNavigationGuards(win: GuardedWindow): void {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
}

export function createCrashRecovery(options: {
  maxRestarts?: number;
  windowMs?: number;
  now?: () => number;
  onRecover: () => void;
  onExhausted?: () => void;
}) {
  const maxRestarts = options.maxRestarts ?? 3;
  const windowMs = options.windowMs ?? 60_000;
  const now = options.now ?? (() => Date.now());
  let timestamps: number[] = [];

  return (): boolean => {
    const current = now();
    timestamps = timestamps.filter(ts => current - ts < windowMs);
    if (timestamps.length >= maxRestarts) {
      options.onExhausted?.();
      return false;
    }
    timestamps.push(current);
    options.onRecover();
    return true;
  };
}

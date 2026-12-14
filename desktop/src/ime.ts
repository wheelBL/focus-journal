export type KeyboardComposingEvent =
  | Pick<KeyboardEvent, 'isComposing' | 'keyCode'>
  | {
      keyCode?: number;
      nativeEvent: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>;
    };

/** True while an IME composition session is active (handles both standard isComposing and Chromium/Windows keyCode 229). */
export function isImeComposing(event: KeyboardComposingEvent): boolean {
  if ('nativeEvent' in event) {
    return Boolean(
      event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || event.keyCode === 229,
    );
  }
  return Boolean(event.isComposing || event.keyCode === 229);
}

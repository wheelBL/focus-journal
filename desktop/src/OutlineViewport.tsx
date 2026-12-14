import {
  useImperativeHandle,
  type CSSProperties,
  type ComponentPropsWithoutRef,
  type ReactNode,
  type Ref,
} from 'react';
import { OUTLINE_ROW_HEIGHT, useOutlineWindow } from './useOutlineWindow';

type WindowState = ReturnType<typeof useOutlineWindow>;
export type OutlineControls = Pick<WindowState, 'onScroll' | 'reveal'>;
type Props = Omit<ComponentPropsWithoutRef<'div'>, 'children'> & {
  controls: Ref<OutlineControls>;
  config: Parameters<typeof useOutlineWindow>;
  children: (state: WindowState) => ReactNode;
};

/** Only this subtree responds to wheel frames. The inspector, filters, keyboard
 * command bindings and persisted workspace location remain owned by Projects. */
export function OutlineViewport({ controls, config, children, onScroll, ...props }: Props) {
  const rows = useOutlineWindow(...config);
  useImperativeHandle(controls, () => ({ onScroll: rows.onScroll, reveal: rows.reveal }));
  return (
    <div
      {...props}
      style={{ ...props.style, '--outline-row-height': OUTLINE_ROW_HEIGHT + 'px' } as CSSProperties}
      className={rows.enabled ? 'outline-scroll virtual-outline' : 'outline-scroll'}
      ref={config[1]}
      onScroll={event => {
        rows.onScroll();
        onScroll?.(event);
      }}
    >
      {children(rows)}
    </div>
  );
}

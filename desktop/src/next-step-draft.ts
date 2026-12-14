import { useContentMemory } from './content-page-state';

type NextStepDraft = { text: string; base: string };

export function useNextStepDraft(workspace: string, id: string, current: string) {
  const [stored, update] = useContentMemory<NextStepDraft | string | null>(
    `journal.finish.${workspace}.${id}`,
    null,
  );
  const draft = typeof stored === 'string' ? { text: stored, base: current } : stored;
  const text = draft?.text ?? '',
    base = draft?.base ?? current;
  const conflict = !!text.trim() && text.trim() !== current && base !== current;
  return {
    text,
    base,
    conflict,
    exists: draft !== null,
    edit: (text: string) => update({ text, base }),
    acceptCurrent: () => update({ text, base: current }),
    clear: () =>
      update(previous => (JSON.stringify(previous) === JSON.stringify(stored) ? null : previous)),
  };
}

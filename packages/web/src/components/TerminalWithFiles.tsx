import { useCardFileLinks } from './CardFileLinks.tsx';
import { TerminalView, type TerminalViewProps } from './TerminalView.tsx';

export function TerminalWithFiles({
  cardId,
  visible,
  ...terminal
}: Omit<TerminalViewProps, 'files'> & {
  readonly cardId: number;
  readonly visible: boolean;
}) {
  const { links, preview } = useCardFileLinks(cardId, 'terminal', visible);
  return (
    <>
      <TerminalView {...terminal} files={links} />
      {preview}
    </>
  );
}

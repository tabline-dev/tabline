import { type FocusEvent, type KeyboardEvent, useRef, useState } from 'react';
import { type UploadFile, usePendingUploads } from '../attachment-uploads.ts';
import { singleLine } from '../single-line.ts';
import { useDictation } from '../workbench/use-dictation.ts';
import { AttachButton, attachableFieldProps, PendingUploadList } from './Attachments.tsx';
import { AutoGrowTextArea } from './AutoGrowTextArea.tsx';
import {
  DictateButton,
  DictationNotice,
  dictatedField,
  keepFocusWhereItIs,
  stopDictationOnEscape,
} from './Dictation.tsx';
import { SendButton } from './SendButton.tsx';

export interface StepTextEditorProps {
  readonly value: string;
  readonly label: string;
  readonly className: string;
  readonly heldFileCount: number;
  readonly onUpload: UploadFile | undefined;
  readonly onSave: (value: string, attachmentIds: readonly number[]) => void;
  readonly onClose: (byKeyboard: boolean) => void;
}

export function StepTextEditor({
  value,
  label,
  className,
  heldFileCount,
  onUpload,
  onSave,
  onClose,
}: StepTextEditorProps) {
  const [draft, setDraft] = useState(value);
  const closed = useRef(false);
  const files = usePendingUploads(onUpload, heldFileCount);
  const attachable = onUpload !== undefined;
  const dictation = useDictation(draft, setDraft);
  const dictated = dictatedField(dictation, draft);
  const holdsFiles = files.uploads.length > 0;
  const savable = !holdsFiles || files.blockedReason === null;
  const close = (byKeyboard: boolean) => {
    closed.current = true;
    onClose(byKeyboard);
  };
  const save = (byKeyboard: boolean) => {
    if (closed.current || !savable) return;
    const typed = singleLine(dictated.value);
    const next = typed === '' ? value : typed;
    if (next !== value || holdsFiles) onSave(next, files.attachmentIds);
    close(byKeyboard);
  };
  const saveOnLeaving = (event: FocusEvent<HTMLFormElement>) => {
    const editor = event.currentTarget;
    const windowLostFocus = !document.hasFocus() && editor.contains(document.activeElement);
    if (windowLostFocus || editor.contains(event.relatedTarget)) return;
    save(false);
  };
  const stopDictation = stopDictationOnEscape(dictation);
  const closeOnEscape = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Escape') return;
    stopDictation(event);
    if (event.isPropagationStopped()) return;
    event.preventDefault();
    close(true);
  };
  return (
    <form
      className="step-editor"
      onSubmit={(event) => {
        event.preventDefault();
        save(true);
      }}
      onBlur={saveOnLeaving}
      onKeyDown={closeOnEscape}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLTextAreaElement)) keepFocusWhereItIs(event);
      }}
    >
      <PendingUploadList
        uploads={files.uploads}
        notice={files.notice}
        onRemove={files.remove}
        onRetry={files.retry}
      />
      <AutoGrowTextArea
        aria-label={label}
        className={`editable-field ${className}${dictated.className}`}
        value={dictated.value}
        autoFocus
        onEnter={() => {
          save(true);
        }}
        onChange={(event) => {
          dictation.interrupt();
          setDraft(event.target.value);
        }}
        {...(attachable ? attachableFieldProps(files.add) : {})}
      />
      <div className="step-editor-tools">
        {dictation.available && <DictateButton dictation={dictation} />}
        {attachable && <AttachButton onFiles={files.add} />}
        {holdsFiles && (
          <SendButton label="Save" title={files.blockedReason ?? 'Save'} disabled={!savable} />
        )}
      </div>
      {dictation.available && <DictationNotice dictation={dictation} />}
    </form>
  );
}

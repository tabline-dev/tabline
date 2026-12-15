import {
  type FocusEvent,
  type KeyboardEvent,
  type Ref,
  useCallback,
  useRef,
  useState,
} from 'react';
import { type UploadFile, usePendingUploads } from '../attachment-uploads.ts';
import { requestIdFor, type SentDraft } from '../compose-request.ts';
import { useDictation } from '../workbench/use-dictation.ts';
import { useCoarsePointer, usePhoneScreen } from '../workbench/use-screen.ts';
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

export interface ComposeFieldProps {
  readonly label: string;
  readonly placeholder: string;
  readonly submitLabel: string;
  readonly multiline?: boolean;
  readonly cleanText: (text: string) => string;
  readonly onAdd: (
    text: string,
    attachmentIds: readonly number[],
    requestId: string,
  ) => Promise<void>;
  readonly onUpload: UploadFile | undefined;
  readonly ref: Ref<HTMLTextAreaElement>;
  readonly tourTarget?: string;
  readonly onDismiss?: () => void;
}

export function ComposeField({
  label,
  placeholder,
  submitLabel,
  multiline = false,
  cleanText,
  onAdd,
  onUpload,
  ref,
  tourTarget,
  onDismiss,
}: ComposeFieldProps) {
  const phone = usePhoneScreen();
  const touch = useCoarsePointer();
  const fieldElement = useRef<HTMLTextAreaElement | null>(null);
  const keepField = useCallback(
    (element: HTMLTextAreaElement | null) => {
      fieldElement.current = element;
      if (typeof ref === 'function') ref(element);
      else if (ref !== null) ref.current = element;
    },
    [ref],
  );
  const [text, setText] = useState('');
  const files = usePendingUploads(onUpload);
  const attachable = onUpload !== undefined;
  const dictation = useDictation(text, setText);
  const dictated = dictatedField(dictation, text);
  const toolCount = Number(attachable) + Number(dictation.available);
  const sending = useRef(false);
  const [inFlight, setInFlight] = useState(false);
  const failedDraft = useRef<SentDraft | null>(null);
  const offersAdd = dictated.value.trim() !== '' || files.uploads.length > 0;
  const savable = !inFlight && files.canSave(cleanText(dictated.value));
  const add = () => {
    if (sending.current) return;
    const typed = dictated.value;
    const cleaned = cleanText(typed);
    if (!files.canSave(cleaned)) return;
    dictation.commitInterim();
    const attachmentIds = files.attachmentIds;
    const requestId = requestIdFor(cleaned, attachmentIds, failedDraft.current);
    const form = fieldElement.current?.form;
    const focusWasInForm = form?.contains(document.activeElement) === true;
    const taken = files.take();
    setText('');
    sending.current = true;
    setInFlight(true);
    const settle = () => {
      sending.current = false;
      setInFlight(false);
    };
    onAdd(cleaned, attachmentIds, requestId).then(
      () => {
        failedDraft.current = null;
        files.release(taken);
        settle();
        if (focusWasInForm) fieldElement.current?.focus();
      },
      () => {
        failedDraft.current = { text: cleaned, attachmentIds, requestId };
        const separator = multiline ? '\n' : ' ';
        setText((current) => (current === '' ? typed : `${typed}${separator}${current}`));
        files.restore(taken);
        settle();
      },
    );
  };
  const dismissal = {
    onBlur: (event: FocusEvent<HTMLFormElement>) => {
      const form = event.currentTarget;
      const windowLostFocus = !document.hasFocus() && form.contains(document.activeElement);
      if (windowLostFocus || form.contains(event.relatedTarget)) return;
      if (!offersAdd && !inFlight) onDismiss?.();
    },
    onKeyDown: (event: KeyboardEvent<HTMLFormElement>) => {
      if (event.key !== 'Escape' || onDismiss === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      onDismiss();
    },
  };
  const newlineOnEnter = phone && touch && multiline;
  const field = (
    <AutoGrowTextArea
      ref={keepField}
      aria-label={label}
      placeholder={placeholder}
      className={`compose-field${dictated.className}`}
      value={dictated.value}
      {...(newlineOnEnter ? {} : { onEnter: add })}
      {...(phone ? { enterKeyHint: newlineOnEnter ? 'enter' : 'send' } : {})}
      onChange={(event) => {
        dictation.interrupt();
        setText(event.target.value);
      }}
      onKeyDown={stopDictationOnEscape(dictation)}
      {...(attachable ? attachableFieldProps(files.add) : {})}
    />
  );
  const uploads = (
    <PendingUploadList
      uploads={files.uploads}
      notice={files.notice}
      onRemove={files.remove}
      onRetry={files.retry}
    />
  );
  const notice = dictation.available && <DictationNotice dictation={dictation} />;
  if (phone) {
    const microphoneShown =
      dictation.available && (dictation.listening || (!offersAdd && !inFlight));
    return (
      <form
        className="compose compose-phone"
        data-tour={tourTarget}
        {...dismissal}
        onSubmit={(event) => {
          event.preventDefault();
          add();
        }}
      >
        {uploads}
        <div className="compose-row">
          {attachable && <AttachButton onFiles={files.add} />}
          {field}
          {microphoneShown ? (
            <DictateButton dictation={dictation} keepsFieldFocused />
          ) : (
            <SendButton
              label={submitLabel}
              title={files.blockedReason ?? submitLabel}
              disabled={!offersAdd || !savable}
              onPointerDown={keepFocusWhereItIs}
              onMouseDown={keepFocusWhereItIs}
            />
          )}
        </div>
        {notice}
      </form>
    );
  }
  return (
    <form
      className="compose"
      data-tour={tourTarget}
      {...dismissal}
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      {uploads}
      <div className="compose-input" data-tools={toolCount}>
        {field}
        {(offersAdd || inFlight) && (
          <SendButton
            label={submitLabel}
            title={files.blockedReason ?? submitLabel}
            disabled={!savable}
          />
        )}
        <span className="compose-tools">
          {dictation.available && <DictateButton dictation={dictation} />}
          {attachable && <AttachButton onFiles={files.add} />}
        </span>
      </div>
      {notice}
    </form>
  );
}

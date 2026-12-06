import { type Ref, useState } from 'react';
import { type UploadFile, usePendingUploads } from '../attachment-uploads.ts';
import { useDictation } from '../workbench/use-dictation.ts';
import { usePhoneScreen } from '../workbench/use-screen.ts';
import { AttachButton, attachableFieldProps, PendingUploadList } from './Attachments.tsx';
import { AutoGrowTextArea } from './AutoGrowTextArea.tsx';
import {
  DictateButton,
  DictationNotice,
  dictatedField,
  stopDictationOnEscape,
} from './Dictation.tsx';

export interface ComposeFieldProps {
  readonly label: string;
  readonly placeholder: string;
  readonly submitLabel: string;
  readonly multiline?: boolean;
  readonly cleanText: (text: string) => string;
  readonly onAdd: (text: string, attachmentIds: readonly number[]) => Promise<void>;
  readonly onUpload: UploadFile | undefined;
  readonly ref: Ref<HTMLTextAreaElement>;
}

function SendIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 19V5" />
      <path d="m5.5 11.5 6.5-6.5 6.5 6.5" />
    </svg>
  );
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
}: ComposeFieldProps) {
  const phone = usePhoneScreen();
  const [text, setText] = useState('');
  const files = usePendingUploads(onUpload);
  const attachable = onUpload !== undefined;
  const dictation = useDictation(text, setText);
  const dictated = dictatedField(dictation, text);
  const toolCount = Number(attachable) + Number(dictation.available);
  const offersAdd = dictated.value.trim() !== '' || files.uploads.length > 0;
  const savable = files.canSave(cleanText(dictated.value));
  const add = () => {
    const cleaned = cleanText(dictated.value);
    if (!files.canSave(cleaned)) return;
    dictation.commitInterim();
    onAdd(cleaned, files.attachmentIds).then(
      () => {
        setText('');
        files.clear();
      },
      () => undefined,
    );
  };
  const newlineOnEnter = phone && multiline;
  const field = (
    <AutoGrowTextArea
      ref={ref}
      aria-label={label}
      placeholder={placeholder}
      className={`compose-field${!phone && offersAdd ? ' compose-field-with-button' : ''}${dictated.className}`}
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
    <PendingUploadList uploads={files.uploads} notice={files.notice} onRemove={files.remove} />
  );
  const notice = dictation.available && <DictationNotice dictation={dictation} />;
  if (phone) {
    const microphoneShown = dictation.available && (dictation.listening || !offersAdd);
    return (
      <form
        className="compose compose-phone"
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
            <DictateButton dictation={dictation} />
          ) : (
            <button
              type="submit"
              className="compose-send"
              aria-label={submitLabel}
              title={files.blockedReason ?? submitLabel}
              disabled={!offersAdd || !savable}
            >
              <SendIcon />
            </button>
          )}
        </div>
        {notice}
      </form>
    );
  }
  return (
    <form
      className="compose"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <div className="compose-input" data-tools={toolCount}>
        {field}
        {offersAdd && (
          <button
            type="submit"
            className="compose-button"
            disabled={!savable}
            title={files.blockedReason ?? undefined}
          >
            {submitLabel}
          </button>
        )}
        <span className="compose-tools">
          {dictation.available && <DictateButton dictation={dictation} />}
          {attachable && <AttachButton onFiles={files.add} />}
        </span>
      </div>
      {notice}
      {uploads}
    </form>
  );
}

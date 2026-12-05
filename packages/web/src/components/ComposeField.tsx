import { type Ref, useState } from 'react';
import { type UploadFile, usePendingUploads } from '../attachment-uploads.ts';
import { useDictation } from '../workbench/use-dictation.ts';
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
  readonly cleanText: (text: string) => string;
  readonly onAdd: (text: string, attachmentIds: readonly number[]) => Promise<void>;
  readonly onUpload: UploadFile | undefined;
  readonly ref: Ref<HTMLTextAreaElement>;
}

export function ComposeField({
  label,
  placeholder,
  submitLabel,
  cleanText,
  onAdd,
  onUpload,
  ref,
}: ComposeFieldProps) {
  const [text, setText] = useState('');
  const files = usePendingUploads(onUpload);
  const attachable = onUpload !== undefined;
  const dictation = useDictation(text, setText);
  const dictated = dictatedField(dictation, text);
  const toolCount = Number(attachable) + Number(dictation.available);
  const offersAdd = dictated.value.trim() !== '' || files.uploads.length > 0;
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
  return (
    <form
      className="compose"
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
    >
      <div className="compose-input" data-tools={toolCount}>
        <AutoGrowTextArea
          ref={ref}
          aria-label={label}
          placeholder={placeholder}
          className={`compose-field${offersAdd ? ' compose-field-with-button' : ''}${dictated.className}`}
          value={dictated.value}
          onEnter={add}
          onChange={(event) => {
            dictation.interrupt();
            setText(event.target.value);
          }}
          onKeyDown={stopDictationOnEscape(dictation)}
          {...(attachable ? attachableFieldProps(files.add) : {})}
        />
        {offersAdd && (
          <button
            type="submit"
            className="compose-button"
            disabled={!files.canSave(cleanText(dictated.value))}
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
      {dictation.available && <DictationNotice dictation={dictation} />}
      <PendingUploadList uploads={files.uploads} notice={files.notice} onRemove={files.remove} />
    </form>
  );
}

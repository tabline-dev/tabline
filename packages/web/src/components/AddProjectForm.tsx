import { useEffect, useRef, useState } from 'react';
import { addProject } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

export interface AddProjectFormProps {
  readonly onAdded: (projectId: number) => void;
  readonly onCancel: () => void;
  readonly className: string;
}

export function AddProjectForm({ onAdded, onCancel, className }: AddProjectFormProps) {
  const [path, setPath] = useState('');
  const [pathMissing, setPathMissing] = useState(false);
  const pathField = useRef<HTMLInputElement>(null);
  const { error, pending, perform } = useAction();
  useEffect(() => {
    pathField.current?.focus();
  }, []);
  return (
    <form
      className={`${className} add-project`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        onCancel();
      }}
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = path.trim();
        if (trimmed === '') {
          setPathMissing(true);
          return;
        }
        perform(async () => {
          const project = await addProject(trimmed);
          onAdded(project.id);
        });
      }}
    >
      <input
        ref={pathField}
        aria-label="Project path"
        placeholder="/absolute/path/to/project"
        aria-invalid={pathMissing}
        value={path}
        onChange={(event) => {
          setPath(event.target.value);
          setPathMissing(false);
        }}
      />
      <button type="submit" disabled={pending}>
        Add
      </button>
      {(pathMissing || error !== null) && (
        <p role="alert" className="error">
          {pathMissing ? 'Enter the path of a project folder' : error}
        </p>
      )}
    </form>
  );
}

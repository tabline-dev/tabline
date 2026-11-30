import type { Project } from '@tracker/core/types';
import { useState } from 'react';
import { addProject } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';

export interface ProjectPickerProps {
  readonly projects: readonly Project[];
  readonly projectId: number | null;
  readonly onChange: (projectId: number | null) => void;
}

export function ProjectPicker({ projects, projectId, onChange }: ProjectPickerProps) {
  const [path, setPath] = useState('');
  const [pathMissing, setPathMissing] = useState(false);
  const { error, perform } = useAction();
  return (
    <div className="project-picker">
      <select
        aria-label="Project"
        value={projectId === null ? '' : String(projectId)}
        onChange={(event) => {
          onChange(event.target.value === '' ? null : Number(event.target.value));
        }}
      >
        <option value="">All projects</option>
        {projects.map((project) => (
          <option key={project.id} value={String(project.id)} title={project.path}>
            {project.name}
          </option>
        ))}
      </select>
      <details className="add-project">
        <summary>Add project</summary>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const trimmed = path.trim();
            if (trimmed === '') {
              setPathMissing(true);
              return;
            }
            perform(async () => {
              const project = await addProject(trimmed);
              setPath('');
              onChange(project.id);
            });
          }}
        >
          <input
            aria-label="Project path"
            placeholder="/absolute/path/to/project"
            aria-invalid={pathMissing}
            value={path}
            onChange={(event) => {
              setPath(event.target.value);
              setPathMissing(false);
            }}
          />
          <button type="submit">Add</button>
        </form>
        {(pathMissing || error !== null) && (
          <p role="alert" className="error">
            {pathMissing ? 'Enter the path of a project folder' : error}
          </p>
        )}
      </details>
    </div>
  );
}

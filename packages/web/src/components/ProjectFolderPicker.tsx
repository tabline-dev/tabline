import type { Project } from '@tracker/core/types';
import { addProject } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { FolderPicker } from './FolderPicker.tsx';

export interface ProjectFolderPickerProps {
  readonly projects: readonly Project[];
  readonly onAdded: (projectId: number) => void;
  readonly onClose: () => void;
}

export function ProjectFolderPicker({ projects, onAdded, onClose }: ProjectFolderPickerProps) {
  const { error, pending, perform } = useAction();
  return (
    <FolderPicker
      initialPath=""
      chosenElsewhere={projects.map((project) => project.path)}
      mustExist
      refusal={error}
      busy={pending}
      onPick={(path) => {
        perform(async () => {
          onAdded((await addProject(path)).id);
        });
      }}
      onClose={onClose}
    />
  );
}

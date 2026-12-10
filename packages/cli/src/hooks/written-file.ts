const pathFieldOfWriteTool: Readonly<Record<string, string>> = {
  Write: 'file_path',
  Edit: 'file_path',
  MultiEdit: 'file_path',
  NotebookEdit: 'notebook_path',
};

export function writtenFileOf(toolName: string | null, toolInput: unknown): string | null {
  if (toolName === null || !Object.hasOwn(pathFieldOfWriteTool, toolName)) return null;
  const field = pathFieldOfWriteTool[toolName];
  if (field === undefined || typeof toolInput !== 'object' || toolInput === null) return null;
  const path: unknown = (toolInput as Record<string, unknown>)[field];
  return typeof path === 'string' && path !== '' ? path : null;
}

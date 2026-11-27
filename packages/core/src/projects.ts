import { basename } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import * as column from './columns.ts';
import { ProjectNotFound } from './errors.ts';
import type { Project } from './types.ts';

export function ensureProject(db: DatabaseSync, path: string): Project {
  const row = db
    .prepare(
      'INSERT INTO project (path, name) VALUES (?, ?) ON CONFLICT (path) DO UPDATE SET path = excluded.path RETURNING *',
    )
    .get(path, projectNameOf(path));
  return toProject(column.requireRow(row, () => new TypeError(`No project row for ${path}`)));
}

export function findProjectByPath(db: DatabaseSync, path: string): Project | undefined {
  const row = db.prepare('SELECT * FROM project WHERE path = ?').get(path);
  return row === undefined ? undefined : toProject(row);
}

export function getProject(db: DatabaseSync, projectId: number): Project {
  const row = db.prepare('SELECT * FROM project WHERE id = ?').get(projectId);
  return toProject(column.requireRow(row, () => new ProjectNotFound(projectId)));
}

export function listProjects(db: DatabaseSync): Project[] {
  return db.prepare('SELECT * FROM project ORDER BY name, id').all().map(toProject);
}

function projectNameOf(path: string): string {
  const name = basename(path);
  return name === '' ? path : name;
}

function toProject(row: column.Row): Project {
  return {
    id: column.integer(row, 'id'),
    path: column.text(row, 'path'),
    name: column.text(row, 'name'),
  };
}

import { describe, expect, it } from 'vitest';
import { createJobRecord } from '../src/relay-deploy/relay-job.ts';

describe('the record of a deploy job', () => {
  it('keeps a marker whole when error output arrives in the middle of its line', () => {
    const job = createJobRecord('deploy', ['Upload', 'Node']);
    job.begin('Upload');
    job.write('::st', 'stdout');
    job.write('Warning: Permanently added the host\n', 'stderr');
    job.write('ep Node\nfetching\n::do', 'stdout');
    job.write('ne\n', 'stdout');
    job.finish();
    expect(job.sawDone()).toBe(true);
    expect(job.view()).toEqual({
      kind: 'deploy',
      state: 'done',
      error: null,
      steps: [
        { name: 'Upload', state: 'done', output: 'Warning: Permanently added the host' },
        { name: 'Node', state: 'done', output: 'fetching' },
      ],
    });
  });

  it('ends as cancelled on the step that was running and ignores what comes after', () => {
    const job = createJobRecord('deploy', ['Upload', 'Node']);
    job.begin('Upload');
    job.cancel();
    job.write('::step Node\n::fail Node late\n');
    job.fail('ssh was stopped');
    expect(job.view()).toMatchObject({
      state: 'failed',
      error: 'Cancelled',
      steps: [
        { name: 'Upload', state: 'failed' },
        { name: 'Node', state: 'pending' },
      ],
    });
  });
});

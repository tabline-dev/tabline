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

  it('marks the step a script reports as failed but keeps the job running until its work ends with that reason', () => {
    const job = createJobRecord('deploy', ['Upload', 'Node', 'Relay']);
    job.begin('Upload');
    job.write('::step Node\nfetching\n::fail Node the command on line 7 failed\n::step Relay\n');
    expect(job.isRunning()).toBe(true);
    expect(job.view()).toMatchObject({
      state: 'running',
      error: null,
      steps: [
        { name: 'Upload', state: 'done' },
        { name: 'Node', state: 'failed', output: 'fetching' },
        { name: 'Relay', state: 'pending' },
      ],
    });
    job.fail('the install stopped (exit status 1)');
    expect(job.view()).toMatchObject({
      state: 'failed',
      error: 'Node: the command on line 7 failed',
    });
  });

  it('ends as failed when the work finishes after a script reported a failed step', () => {
    const job = createJobRecord('deploy', ['Upload', 'Node']);
    job.begin('Upload');
    job.write('::step Node\n::fail Node no disk space\n::done\n');
    job.finish();
    expect(job.view()).toMatchObject({ state: 'failed', error: 'Node: no disk space' });
  });

  it('ends no step as still running when the script reports a failure for another step', () => {
    const job = createJobRecord('deploy', ['Upload', 'Node', 'Relay']);
    job.begin('Upload');
    job.write('::step Relay\n::fail Node checksum mismatch\n');
    job.fail('the install stopped (exit status 1)');
    expect(job.view()).toMatchObject({
      state: 'failed',
      error: 'Node: checksum mismatch',
      steps: [
        { name: 'Upload', state: 'done' },
        { name: 'Node', state: 'failed' },
        { name: 'Relay', state: 'failed' },
      ],
    });
  });

  it('tells that a script reported a failed step', () => {
    const job = createJobRecord('deploy', ['Upload', 'Node']);
    job.begin('Upload');
    expect(job.reportedFailure()).toBe(false);
    job.write('::step Node\n::fail Node no disk space\n::done\n');
    expect(job.reportedFailure()).toBe(true);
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

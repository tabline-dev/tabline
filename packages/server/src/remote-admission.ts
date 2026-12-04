import type { StreamOpen } from '@tracker/relay/protocol';

export type RemoteAdmission = (open: StreamOpen) => boolean;

export const remoteRefusal = 'Remote access needs a paired device';

export const admitsRemote: RemoteAdmission = () => false;

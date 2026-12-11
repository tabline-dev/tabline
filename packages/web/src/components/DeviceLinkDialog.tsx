import type { Device, PairingLink } from '@tracker/core/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { startDeviceLink } from '../api/client.ts';
import { useAction } from '../api/use-action.ts';
import { useModalPicker } from '../workbench/use-modal-picker.ts';
import { useNarrowScreen } from '../workbench/use-screen.ts';
import { PairingStep } from './DevicePermissionsDialog.tsx';
import { SheetBar } from './SheetBar.tsx';

export function DeviceLinkDialog({
  device,
  devices,
  onClose,
}: {
  readonly device: Device;
  readonly devices: readonly Device[] | null;
  readonly onClose: () => void;
}) {
  const { dialogProps } = useModalPicker(onClose);
  const closable = useNarrowScreen();
  const [pairing, setPairing] = useState<PairingLink | null>(null);
  const { error, perform } = useAction();
  const title = `New link for ${device.name}`;
  const latestRequest = useRef(0);
  const requestLink = useCallback(() => {
    latestRequest.current += 1;
    const request = latestRequest.current;
    perform(async () => {
      const link = await startDeviceLink(device.id);
      if (request === latestRequest.current) setPairing(link);
    });
  }, [perform, device.id]);
  useEffect(requestLink, [requestLink]);
  return (
    <dialog {...dialogProps} className="picker device-dialog" aria-label={title}>
      {closable && <SheetBar title={title} onClose={onClose} />}
      <div className="picker-body">
        {!closable && <h2 className="device-dialog-title">{title}</h2>}
        {pairing === null ? (
          <p className="muted">{error === null ? 'Making a link…' : ''}</p>
        ) : (
          <PairingStep
            pairing={pairing}
            devices={devices}
            deviceId={device.id}
            onRenew={requestLink}
            onClose={onClose}
          />
        )}
        {error !== null && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    </dialog>
  );
}

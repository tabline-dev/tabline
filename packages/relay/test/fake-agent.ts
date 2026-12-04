import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { WebSocket } from 'ws';
import {
  agentPath,
  challengeContext,
  decodeFrame,
  encodeFrame,
  type Frame,
} from '../src/protocol.ts';

export interface BoardKeys {
  readonly privateKey: KeyObject;
  readonly publicKeyPem: string;
}

export function generateBoardKeys(): BoardKeys {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKey,
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  };
}

export interface FakeAgent {
  readonly socket: WebSocket;
  readonly frames: Frame[];
  readonly send: (frame: Frame) => void;
  readonly nextFrame: (matches: (frame: Frame) => boolean) => Promise<Frame>;
  readonly closed: Promise<{ code: number; reason: string }>;
}

export type AgentOutcome =
  | { readonly kind: 'ready'; readonly agent: FakeAgent }
  | { readonly kind: 'closed'; readonly code: number; readonly reason: string }
  | { readonly kind: 'refused'; readonly status: number };

export function connectFakeAgent(relayUrl: string, privateKey: KeyObject): Promise<AgentOutcome> {
  const socket = new WebSocket(`${relayUrl.replace(/^http/, 'ws')}${agentPath}`);
  const frames: Frame[] = [];
  const waiters: { matches: (frame: Frame) => boolean; resolve: (frame: Frame) => void }[] = [];
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.on('close', (code, reason) => {
      resolve({ code, reason: reason.toString() });
    });
  });
  const agent: FakeAgent = {
    socket,
    frames,
    send: (frame) => {
      socket.send(encodeFrame(frame));
    },
    nextFrame: (matches) => {
      const seen = frames.find(matches);
      if (seen !== undefined) {
        frames.splice(frames.indexOf(seen), 1);
        return Promise.resolve(seen);
      }
      return new Promise((resolve) => waiters.push({ matches, resolve }));
    },
    closed,
  };
  return new Promise((resolve) => {
    socket.on('unexpected-response', (_request, response) => {
      resolve({ kind: 'refused', status: response.statusCode ?? 0 });
    });
    socket.on('error', () => {
      socket.terminate();
    });
    void closed.then(({ code, reason }) => {
      resolve({ kind: 'closed', code, reason });
    });
    socket.on('message', (data: Buffer, isBinary) => {
      if (!isBinary) {
        const message = JSON.parse(data.toString()) as { type: string; nonce?: string };
        if (message.type === 'challenge') {
          const signature = sign(
            null,
            Buffer.from(`${challengeContext}${message.nonce ?? ''}`),
            privateKey,
          );
          socket.send(JSON.stringify({ type: 'proof', signature: signature.toString('base64') }));
        }
        if (message.type === 'ready') resolve({ kind: 'ready', agent });
        return;
      }
      const frame = decodeFrame(data);
      const waiter = waiters.find((candidate) => candidate.matches(frame));
      if (waiter === undefined) {
        frames.push(frame);
        return;
      }
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.resolve(frame);
    });
  });
}

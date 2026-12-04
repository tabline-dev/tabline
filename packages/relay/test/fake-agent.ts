import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import { WebSocket } from 'ws';
import {
  agentPath,
  challengeMessage,
  challengePath,
  decodeFrame,
  encodeFrame,
  type Frame,
  nonceHeader,
  signatureHeader,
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
  readonly sendRaw: (bytes: Buffer) => void;
  readonly nextFrame: (matches: (frame: Frame) => boolean) => Promise<Frame>;
  readonly closed: Promise<{ code: number; reason: string }>;
}

export type AgentOutcome =
  | { readonly kind: 'ready'; readonly agent: FakeAgent }
  | { readonly kind: 'refused'; readonly status: number; readonly body: string };

export interface AgentProof {
  readonly nonce: string;
  readonly signature: string;
}

export async function proveTo(
  relayUrl: string,
  privateKey: KeyObject,
  host: string,
): Promise<AgentProof> {
  const response = await fetch(`${relayUrl}${challengePath}`);
  const { nonce } = (await response.json()) as { nonce: string };
  return {
    nonce,
    signature: sign(null, challengeMessage(host, nonce), privateKey).toString('base64'),
  };
}

export async function connectFakeAgent(
  relayUrl: string,
  privateKey: KeyObject,
  host = 'relay.test',
  proof?: AgentProof,
): Promise<AgentOutcome> {
  const { nonce, signature } = proof ?? (await proveTo(relayUrl, privateKey, host));
  const socket = new WebSocket(`${relayUrl.replace(/^http/, 'ws')}${agentPath}`, {
    headers: { [nonceHeader]: nonce, [signatureHeader]: signature },
  });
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
    sendRaw: (bytes) => {
      socket.send(bytes);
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
  socket.on('message', (data: Buffer) => {
    const frame = decodeFrame(data);
    const waiter = waiters.find((candidate) => candidate.matches(frame));
    if (waiter === undefined) {
      frames.push(frame);
      return;
    }
    waiters.splice(waiters.indexOf(waiter), 1);
    waiter.resolve(frame);
  });
  return new Promise((resolve) => {
    socket.on('unexpected-response', (_request, response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        body += chunk;
      });
      response.on('end', () => {
        resolve({ kind: 'refused', status: response.statusCode ?? 0, body });
        socket.terminate();
      });
    });
    socket.on('error', () => undefined);
    socket.on('open', () => {
      resolve({ kind: 'ready', agent });
    });
  });
}

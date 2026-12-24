import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..');
const openApiPath = '/.well-known/openapi.json';

function siteFile(name: string): string {
  return readFileSync(join(repo, 'site', name), 'utf8');
}

function waitlistForms(): string[] {
  return [...siteFile('index.html').matchAll(/<form class="signup"[\s\S]*?<\/form>/g)].map(
    (match) => match[0],
  );
}

interface WaitlistOperation {
  readonly description: string;
  readonly requestBody: {
    readonly required: boolean;
    readonly content: Record<
      string,
      {
        readonly schema: {
          readonly required: readonly string[];
          readonly additionalProperties: boolean;
          readonly properties: Record<string, Record<string, unknown>>;
        };
      }
    >;
  };
  readonly responses: Record<string, unknown>;
}

interface OpenApiDocument {
  readonly openapi: string;
  readonly info: { readonly title: string; readonly description: string };
  readonly servers: readonly { readonly url: string }[];
  readonly paths: Record<string, Record<string, unknown>>;
}

function openApi(): OpenApiDocument {
  return JSON.parse(siteFile(openApiPath.slice(1))) as OpenApiDocument;
}

function waitlistOperation(): WaitlistOperation {
  return openApi().paths['/v1/waitlist']?.['post'] as WaitlistOperation;
}

describe('the waitlist forms on the landing', () => {
  it('sends a required consent box as consent=yes from both forms', () => {
    const forms = waitlistForms();
    expect(forms).toHaveLength(2);
    for (const form of forms) {
      expect(form).toContain('<input type="checkbox" name="consent" value="yes" required>');
    }
  });

  it('sends the consent box with a sign-up made by the page script', () => {
    expect(siteFile('main.js')).toContain("consent: fields.get('consent') === 'yes'");
  });
});

describe('the OpenAPI description of the waitlist for agents', () => {
  it('describes Tabline, how to install it and where to read more', () => {
    const document = openApi();
    expect(document.openapi).toBe('3.1.0');
    for (const fact of [
      'npm i -g @tabline-dev/tabline && tabline',
      'Node 24',
      'Claude Code',
      'WSL 2',
      'https://docs.tabline.tech',
      'https://tabline.tech/contact',
    ]) {
      expect(document.info.description).toContain(fact);
    }
    expect(document.servers).toEqual([{ url: 'https://cloud.tabline.tech' }]);
    expect(Object.keys(document.paths)).toEqual(['/v1/waitlist']);
    expect(Object.keys(document.paths['/v1/waitlist'] ?? {})).toEqual(['post']);
  });

  it('requires consent that is exactly true and given by the person after reading the consent text', () => {
    const operation = waitlistOperation();
    const schema = operation.requestBody.content['application/json']?.schema;
    expect(operation.requestBody.required).toBe(true);
    expect(schema?.required).toEqual(['email', 'plan', 'source', 'consent']);
    expect(schema?.additionalProperties).toBe(false);
    expect(schema?.properties['consent']).toMatchObject({ type: 'boolean', const: true });
    expect(schema?.properties['plan']).toMatchObject({ enum: ['pro', 'team'] });
    expect(schema?.properties['source']).toMatchObject({ const: 'site' });
    expect(operation.description).toContain('https://tabline.tech/consent');
    expect(operation.description).toContain('person whose email');
    expect(operation.description).toContain('rate-limited');
    expect(Object.keys(operation.responses)).toEqual(['200', '400', '403', '429']);
  });

  it('is linked from the landing head and from llms.txt', () => {
    expect(siteFile('index.html')).toContain(
      `<link rel="service-desc" type="application/vnd.oai.openapi+json" href="${openApiPath}">`,
    );
    expect(siteFile('llms.txt')).toContain(`(https://tabline.tech${openApiPath})`);
  });
});

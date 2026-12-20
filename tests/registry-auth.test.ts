import { describe, expect, it } from 'vitest';
import {
  MCP_REGISTRY_AUTH_PATH,
  MCP_REGISTRY_AUTH_RECORD,
  handleRegistryAuth,
} from '../src/lib/mcp/registry-auth';
import worker from '../worker/index';

const env = () =>
  ({
    ASSETS: { fetch: async () => new Response('<html>static</html>', { status: 200 }) },
    SITE_URL: 'https://mybenefitradar.com',
  }) as never;

describe('MCP registry HTTP authentication', () => {
  it('serves the proof record as text/plain (GET)', async () => {
    const res = handleRegistryAuth(new Request(`https://mybenefitradar.com${MCP_REGISTRY_AUTH_PATH}`));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('location')).toBeNull();
    expect(await res.text()).toBe(MCP_REGISTRY_AUTH_RECORD);
  });

  it('record is an Ed25519 MCPv1 proof (the format the registry prints)', () => {
    expect(MCP_REGISTRY_AUTH_RECORD).toMatch(/^v=MCPv1; k=ed25519; p=[A-Za-z0-9+/]{43}=$/);
  });

  it('rejects methods other than GET', async () => {
    const res = handleRegistryAuth(
      new Request(`https://mybenefitradar.com${MCP_REGISTRY_AUTH_PATH}`, { method: 'POST' }),
    );
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('GET');
  });

  it('Worker routes /.well-known/mcp-registry-auth before static assets on the canonical host', async () => {
    const res = await worker.fetch(
      new Request(`https://mybenefitradar.com${MCP_REGISTRY_AUTH_PATH}`, {
        headers: { accept: 'text/plain', 'user-agent': 'mcp-registry/1.0' },
      }),
      env(),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(res.headers.get('x-robots-tag')).toBeNull();
    expect(await res.text()).toBe(MCP_REGISTRY_AUTH_RECORD);
  });
});

// registry.modelcontextprotocol.io 도메인 소유 확인(HTTP 인증).
// /.well-known/mcp-registry-auth 가 이 증명 레코드를 text/plain 200(리다이렉트 없음)으로 응답한다.
// Cloudflare DNS TXT 변경 없이 `mcp-publisher login http --domain mybenefitradar.com` 이 통과하고
// docs/mcp-registry/server.json 을 com.mybenefitradar/benefits 로 게시할 수 있다.
// 공개 값만 둔다 — 개인키는 저장소에 넣지 않는다. 키 교체: 새 Ed25519 키를 만들어 p= 만 바꿔 배포한 뒤 새 키로 로그인.
export const MCP_REGISTRY_AUTH_PATH = '/.well-known/mcp-registry-auth';
export const MCP_REGISTRY_AUTH_RECORD = 'v=MCPv1; k=ed25519; p=GiPaTu7If+CrjDDzKoBd3pXNLPPkPiqIDgu6+MqBsMI=';

/** 레지스트리는 GET + Accept: text/plain + User-Agent: mcp-registry/1.0 으로 10초 안에 읽고 3xx 를 따라가지 않는다. */
export function handleRegistryAuth(request: Request): Response {
  if (request.method !== 'GET') {
    return new Response(null, { status: 405, headers: { allow: 'GET' } });
  }
  return new Response(MCP_REGISTRY_AUTH_RECORD, {
    status: 200,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'public, max-age=300',
    },
  });
}

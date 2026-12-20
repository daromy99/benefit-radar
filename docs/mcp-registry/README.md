# MCP 레지스트리 등록 (혜택레이더 `/mcp`)

이 폴더는 `/mcp` 서버를 공식 MCP Registry(`registry.modelcontextprotocol.io`)에 게시할 때 쓰는
산출물입니다. 서버 메타데이터는 `server.json`, 도메인 소유 확인 레코드는
`src/lib/mcp/registry-auth.ts`(워커 라우트 `/.well-known/mcp-registry-auth`)에 있습니다.

## 게시 정보

- 이름: `com.mybenefitradar/benefits` (도메인 기반 네임스페이스)
- 원격 엔드포인트: `https://mybenefitradar.com/mcp` (Streamable HTTP, 무인증, 읽기 전용 4도구:
  `search_benefits`·`get_grant_detail`·`get_refund_detail`·`list_urgent_deadlines`)
- 홈페이지: `https://mybenefitradar.com`
- 도메인 확인: HTTP 인증 — `https://mybenefitradar.com/.well-known/mcp-registry-auth` 가
  Ed25519 공개키 증명 레코드(`v=MCPv1; k=ed25519; p=…`)를 `text/plain` 200으로 응답합니다
  (리다이렉트 없음, Cloudflare DNS TXT 변경 불필요). 정적 에셋이 아니라 워커가 먼저 처리하도록
  `wrangler.jsonc` 의 `run_worker_first` 에 경로를 넣었습니다.

## 게시 절차

```bash
# 레지스트리에 내려받은 최신 mcp-publisher 사용 (2026-12 기준 1.8.26)
mcp-publisher validate docs/mcp-registry/server.json
mcp-publisher login http --domain=mybenefitradar.com --private-key-file <hex 파일>
mcp-publisher publish docs/mcp-registry/server.json

# 확인
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=com.mybenefitradar%2Fbenefits"
```

- 개인키(Ed25519 hex 64자)는 저장소·문서에 두지 않습니다. 잃어도 새 키를 만들어
  `MCP_REGISTRY_AUTH_RECORD`의 `p=`만 교체·배포하면 같은 이름으로 다시 게시할 수 있습니다.
- `server.json`의 `description`은 100자 이내, `name`은 `namespace/name` 형식이어야 합니다.
- **버전 올리기**: `version`을 바꾼 뒤 같은 순서로 `login` → `publish`.

## 배포 전 확인

```bash
curl -sS -o - -w '\n%{http_code}\n' \
  -H 'Accept: text/plain' -A 'mcp-registry/1.0' \
  https://mybenefitradar.com/.well-known/mcp-registry-auth
```

레지스트리는 Google Cloud에서 이 경로를 `GET`으로 읽습니다. 200 + 증명 레코드 본문이어야 하고
3xx 리다이렉트·HTML 오류 페이지·봇 차단이 있으면 `login http`가 실패합니다.

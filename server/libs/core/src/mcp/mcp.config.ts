import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Logger } from '@nestjs/common';
import { NodeKind } from '../engine/node.types';

/** mcp-servers.json의 서버 1개 정의 */
export interface McpServerConfig {
  /** 노드 type 네임스페이스로 쓰임: mcp:<name>:<tool> */
  name: string;
  /** stdio로 스폰할 명령 (예: 'node') */
  command: string;
  /** 명령 인자 (예: ['mcp/demo-mcp-server.mjs']) */
  args?: string[];
  /** 이 서버 tool들의 노드 kind (기본 'action') */
  kind?: NodeKind;
}

const logger = new Logger('McpConfig');

/**
 * server/mcp-servers.json을 읽어 서버 목록을 반환한다.
 * 파일이 없거나 비면 빈 배열 → 브릿지는 no-op, 앱은 정상 기동한다(MCP는 옵트인).
 */
export function loadMcpServers(cwd: string = process.cwd()): McpServerConfig[] {
  const path = resolve(cwd, 'mcp-servers.json');
  if (!existsSync(path)) {
    logger.log('mcp-servers.json 없음 → MCP 브릿지 비활성');
    return [];
  }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf-8')) as { servers?: McpServerConfig[] };
    return parsed.servers ?? [];
  } catch (e) {
    logger.warn(`mcp-servers.json 파싱 실패 → 무시: ${e instanceof Error ? e.message : e}`);
    return [];
  }
}

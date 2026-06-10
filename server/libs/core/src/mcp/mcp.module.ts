import { Module } from '@nestjs/common';
import { NodesModule } from '../nodes/nodes.module';
import { McpBridgeService } from './mcp-bridge.service';

/**
 * MCP 브릿지 모듈. NodesModule(NodeRegistry)에 의존해, 부팅 시 MCP 서버의 tool들을
 * 동적 노드로 등록한다. CoreModule이 이 모듈을 import하면 api·worker 모두 MCP 노드를 갖는다.
 */
@Module({
  imports: [NodesModule],
  providers: [McpBridgeService],
})
export class McpModule {}

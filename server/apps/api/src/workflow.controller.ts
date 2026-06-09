import { Body, Controller, Get, NotFoundException, Param, Post, Put } from '@nestjs/common';
import { ExecutionService, NodeRegistry, WorkflowService } from '@core';
import { SaveWorkflowDto, TriggerDto } from './dto';

@Controller()
export class WorkflowController {
  constructor(
    private readonly workflows: WorkflowService,
    private readonly executions: ExecutionService,
    private readonly registry: NodeRegistry,
  ) {}

  /** 빌더 팔레트: 레지스트리에 등록된 노드 목록(자동 반영). */
  @Get('node-types')
  nodeTypes() {
    return this.registry.describe();
  }

  @Get('workflows')
  list() {
    return this.workflows.findAll();
  }

  @Post('workflows')
  create(@Body() dto: SaveWorkflowDto) {
    return this.workflows.create(dto);
  }

  @Get('workflows/:id')
  get(@Param('id') id: string) {
    return this.workflows.findOne(id);
  }

  @Put('workflows/:id')
  update(@Param('id') id: string, @Body() dto: SaveWorkflowDto) {
    return this.workflows.update(id, dto);
  }

  /** 수동 실행 (빌더 Run 버튼). */
  @Post('workflows/:id/run')
  run(@Param('id') id: string, @Body() dto: TriggerDto) {
    return this.workflows.trigger(id, dto.payload ?? {});
  }

  /** Webhook 트리거 — 수동 실행과 동일 경로. body 전체가 payload. */
  @Post('hooks/:id')
  hook(@Param('id') id: string, @Body() payload: Record<string, any>) {
    return this.workflows.trigger(id, payload ?? {});
  }

  @Get('workflows/:id/executions')
  executionsOf(@Param('id') id: string) {
    return this.executions.listByWorkflow(id);
  }

  @Get('executions/:id')
  async execution(@Param('id') id: string) {
    const e = await this.executions.findOne(id);
    if (!e) throw new NotFoundException(`execution '${id}' 없음`);
    return e;
  }
}

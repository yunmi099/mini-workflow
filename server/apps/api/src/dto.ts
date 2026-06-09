import { Type } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { WorkflowDefinition, WorkflowStatus } from '@core';

class NodeJsonDto {
  @IsString() id: string;
  @IsString() type: string;
  @IsOptional() @IsObject() config?: Record<string, any>;
}

class EdgeJsonDto {
  @IsString() from: string;
  @IsString() to: string;
  @IsOptional() @IsString() label?: string;
}

class DefinitionDto implements WorkflowDefinition {
  @IsArray() @ValidateNested({ each: true }) @Type(() => NodeJsonDto) nodes: NodeJsonDto[];
  @IsArray() @ValidateNested({ each: true }) @Type(() => EdgeJsonDto) edges: EdgeJsonDto[];
}

export class SaveWorkflowDto {
  @IsString() name: string;
  @ValidateNested() @Type(() => DefinitionDto) definition: DefinitionDto;
  @IsOptional() @IsIn(['active', 'draft']) status?: WorkflowStatus;
}

export class TriggerDto {
  /** 트리거 payload — 자유 형태(JSON) */
  @IsOptional() @IsObject() payload?: Record<string, any>;
}

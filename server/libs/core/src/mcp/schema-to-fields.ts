import { NodeConfigField } from '../engine/node.types';

/** MCP tool의 inputSchema(JSON Schema)에서 우리가 보는 부분만 추린 형태 */
export interface JsonSchema {
  type?: string;
  properties?: Record<string, JsonSchemaProp>;
  required?: string[];
}
interface JsonSchemaProp {
  type?: string | string[];
  description?: string;
  title?: string;
  enum?: any[];
}

/**
 * MCP tool inputSchema → 빌더 configFields 변환.
 *   - enum 있으면 select
 *   - number/integer → number
 *   - 그 외(string/boolean/미지정) → string 폴백
 * top-level properties만 다룬다(중첩 객체는 토이 범위 밖, string으로 떨어짐).
 */
export function schemaToConfigFields(schema?: JsonSchema): NodeConfigField[] {
  const props = schema?.properties;
  if (!props) return [];

  return Object.entries(props).map(([key, prop]) => {
    const label = prop.title ?? prop.description ?? key;
    if (Array.isArray(prop.enum) && prop.enum.length > 0) {
      return { key, label, type: 'select', options: prop.enum.map(String) };
    }
    const t = Array.isArray(prop.type) ? prop.type[0] : prop.type;
    if (t === 'number' || t === 'integer') {
      return { key, label, type: 'number', placeholder: prop.description };
    }
    return { key, label, type: 'string', placeholder: prop.description };
  });
}

import { schemaToConfigFields } from './schema-to-fields';

describe('schemaToConfigFields (MCP inputSchema → configFields)', () => {
  it('string 프로퍼티 → string 필드 (description은 placeholder로)', () => {
    const fields = schemaToConfigFields({
      type: 'object',
      properties: { text: { type: 'string', description: '변환할 문자열' } },
    });
    expect(fields).toEqual([
      { key: 'text', label: '변환할 문자열', type: 'string', placeholder: '변환할 문자열' },
    ]);
  });

  it('number/integer → number 필드', () => {
    const fields = schemaToConfigFields({
      properties: { a: { type: 'number' }, b: { type: 'integer' } },
    });
    expect(fields.map((f) => f.type)).toEqual(['number', 'number']);
  });

  it('enum → select 필드(options 문자열화)', () => {
    const fields = schemaToConfigFields({
      properties: { mode: { type: 'string', enum: ['fast', 'slow'] } },
    });
    expect(fields[0]).toMatchObject({ key: 'mode', type: 'select', options: ['fast', 'slow'] });
  });

  it('미지정/기타 타입 → string 폴백', () => {
    const fields = schemaToConfigFields({ properties: { x: {}, y: { type: 'boolean' } } });
    expect(fields.map((f) => f.type)).toEqual(['string', 'string']);
  });

  it('properties 없으면 빈 배열', () => {
    expect(schemaToConfigFields(undefined)).toEqual([]);
    expect(schemaToConfigFields({ type: 'object' })).toEqual([]);
  });
});

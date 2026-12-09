import { describe, expect, it } from 'vitest';
import { splitSqlStatements, tokenizeStatement } from './tokenize';

const texts = (sql: string) => splitSqlStatements('a.sql', sql).statements.map((item) => item.text);

describe('SQL splitter edge cases', () => {
  it('does not open a dollar quote for a $ that continues an identifier', () => {
    const sql = 'create table a$b$ (id uuid);\ncreate table c (id uuid);';
    expect(texts(sql)).toEqual(['create table a$b$ (id uuid)', 'create table c (id uuid)']);
    const words = tokenizeStatement('select 1$x$ from t').map((token) => token.kind);
    expect(words).not.toContain('string');
  });

  it('keeps BEGIN ATOMIC function bodies (with nested CASE) in one statement', () => {
    const sql = [
      'create or replace function f(x int) returns int language sql',
      'begin atomic',
      '  select case when x > 0 then 1 else 0 end;',
      '  select 2;',
      'end;',
      'create function g() returns int language sql return 1;',
      'begin;',
      'create table t (id uuid);',
      'commit;',
    ].join('\n');
    const statements = texts(sql);
    expect(statements).toHaveLength(5);
    expect(statements[0]).toMatch(/^create or replace function f[\s\S]*select 2;\nend$/);
    expect(statements.slice(1)).toEqual([
      'create function g() returns int language sql return 1',
      'begin',
      'create table t (id uuid)',
      'commit',
    ]);
  });

  it('splits a pathological whitespace run in linear time', () => {
    const sql = `select 1${' '.repeat(200_000)};${'$'.repeat(100_000)}`;
    const started = performance.now();
    const result = splitSqlStatements('a.sql', sql);
    expect(performance.now() - started).toBeLessThan(500);
    expect(result.statements[0].text).toBe('select 1');
  });
});

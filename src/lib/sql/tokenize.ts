export interface SqlStatement {
  file: string;
  index: number;
  line: number;
  text: string;
}

export interface SplitSqlResult {
  statements: SqlStatement[];
  warnings: string[];
}

export type SqlTokenKind = 'word' | 'identifier' | 'string' | 'number' | 'punct';

export interface SqlToken {
  kind: SqlTokenKind;
  value: string;
  start: number;
  end: number;
  line: number;
  quoted?: boolean;
}

function countNewlines(text: string): number {
  let count = 0;
  for (const char of text) if (char === '\n') count += 1;
  return count;
}

function dollarDelimiterAt(text: string, index: number): string | null {
  const match = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(index));
  return match ? match[0] : null;
}

function escapePrefixedString(text: string, quoteIndex: number): boolean {
  const previous = text[quoteIndex - 1];
  if (previous !== 'E' && previous !== 'e') return false;
  const before = text[quoteIndex - 2];
  return before === undefined || !/[A-Za-z0-9_$]/.test(before);
}

export function splitSqlStatements(file: string, source: string): SplitSqlResult {
  const text = source.charCodeAt(0) === 0xfeff ? source.slice(1) : source;
  const statements: SqlStatement[] = [];
  const warnings: string[] = [];
  let buffer = '';
  let active = false;
  let statementLine = 1;
  let line = 1;
  let index = 0;

  const finish = () => {
    const trimmed = buffer.replace(/\s+$/, '');
    if (trimmed.trim().length > 0) {
      statements.push({
        file,
        index: statements.length + 1,
        line: statementLine,
        text: trimmed,
      });
    }
    buffer = '';
    active = false;
  };

  while (index < text.length) {
    const char = text[index];

    if (char === '\r') {
      index += 1;
      continue;
    }

    if (char === '\n') {
      line += 1;
      if (active) buffer += '\n';
      index += 1;
      continue;
    }

    if (char === '-' && text[index + 1] === '-') {
      while (index < text.length && text[index] !== '\n') index += 1;
      if (active) buffer += ' ';
      continue;
    }

    if (char === '/' && text[index + 1] === '*') {
      const startLine = line;
      index += 2;
      let depth = 1;
      while (index < text.length && depth > 0) {
        if (text[index] === '/' && text[index + 1] === '*') {
          depth += 1;
          index += 2;
        } else if (text[index] === '*' && text[index + 1] === '/') {
          depth -= 1;
          index += 2;
        } else {
          if (text[index] === '\n') line += 1;
          index += 1;
        }
      }
      if (depth > 0) {
        warnings.push(`${file}:${startLine}: unterminated block comment`);
      }
      if (active) buffer += ' ';
      continue;
    }

    if (!active && /\s/.test(char)) {
      index += 1;
      continue;
    }

    if (char === ';') {
      finish();
      index += 1;
      continue;
    }

    if (!active) {
      active = true;
      statementLine = line;
    }

    if (char === '"') {
      const start = index;
      index += 1;
      let closed = false;
      while (index < text.length) {
        if (text[index] === '"') {
          if (text[index + 1] === '"') {
            index += 2;
            continue;
          }
          index += 1;
          closed = true;
          break;
        }
        if (text[index] === '\n') line += 1;
        index += 1;
      }
      if (!closed) warnings.push(`${file}:${line}: unterminated quoted identifier`);
      buffer += text.slice(start, index);
      continue;
    }

    if (char === "'") {
      const start = index;
      const backslashEscapes = escapePrefixedString(text, index);
      index += 1;
      let closed = false;
      while (index < text.length) {
        if (backslashEscapes && text[index] === '\\') {
          index += 2;
          continue;
        }
        if (text[index] === "'") {
          if (text[index + 1] === "'") {
            index += 2;
            continue;
          }
          index += 1;
          closed = true;
          break;
        }
        if (text[index] === '\n') line += 1;
        index += 1;
      }
      if (!closed) warnings.push(`${file}:${line}: unterminated string literal`);
      buffer += text.slice(start, index);
      continue;
    }

    if (char === '$') {
      const delimiter = dollarDelimiterAt(text, index);
      if (delimiter) {
        const start = index;
        const closing = text.indexOf(delimiter, index + delimiter.length);
        if (closing === -1) {
          warnings.push(`${file}:${line}: unterminated dollar-quoted string`);
          buffer += text.slice(start);
          line += countNewlines(text.slice(start));
          index = text.length;
        } else {
          const end = closing + delimiter.length;
          const raw = text.slice(start, end);
          buffer += raw;
          line += countNewlines(raw);
          index = end;
        }
        continue;
      }
    }

    buffer += char;
    index += 1;
  }

  finish();
  return { statements, warnings };
}

export function tokenizeStatement(source: string, baseLine = 1): SqlToken[] {
  const tokens: SqlToken[] = [];
  let index = 0;
  let line = baseLine;

  const push = (kind: SqlTokenKind, start: number, end: number, tokenLine: number, quoted?: boolean) => {
    tokens.push({
      kind,
      value: source.slice(start, end),
      start,
      end,
      line: tokenLine,
      ...(quoted ? { quoted: true } : {}),
    });
  };

  while (index < source.length) {
    const char = source[index];

    if (char === '\n') {
      line += 1;
      index += 1;
      continue;
    }
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    if (char === '-' && source[index + 1] === '-') {
      while (index < source.length && source[index] !== '\n') index += 1;
      continue;
    }

    if (char === '/' && source[index + 1] === '*') {
      index += 2;
      let depth = 1;
      while (index < source.length && depth > 0) {
        if (source[index] === '/' && source[index + 1] === '*') {
          depth += 1;
          index += 2;
        } else if (source[index] === '*' && source[index + 1] === '/') {
          depth -= 1;
          index += 2;
        } else {
          if (source[index] === '\n') line += 1;
          index += 1;
        }
      }
      continue;
    }

    if (char === '"') {
      const start = index;
      const tokenLine = line;
      index += 1;
      let value = '';
      while (index < source.length) {
        if (source[index] === '"') {
          if (source[index + 1] === '"') {
            value += '"';
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        if (source[index] === '\n') line += 1;
        value += source[index];
        index += 1;
      }
      tokens.push({ kind: 'identifier', value, start, end: index, line: tokenLine, quoted: true });
      continue;
    }

    if (char === "'") {
      const start = index;
      const tokenLine = line;
      const backslashEscapes = escapePrefixedString(source, index);
      index += 1;
      while (index < source.length) {
        if (backslashEscapes && source[index] === '\\') {
          index += 2;
          continue;
        }
        if (source[index] === "'") {
          if (source[index + 1] === "'") {
            index += 2;
            continue;
          }
          index += 1;
          break;
        }
        if (source[index] === '\n') line += 1;
        index += 1;
      }
      push('string', start, index, tokenLine);
      continue;
    }

    if (char === '$') {
      const delimiter = dollarDelimiterAt(source, index);
      if (delimiter) {
        const start = index;
        const tokenLine = line;
        const closing = source.indexOf(delimiter, index + delimiter.length);
        if (closing === -1) {
          line += countNewlines(source.slice(index));
          index = source.length;
        } else {
          index = closing + delimiter.length;
          line += countNewlines(source.slice(start, index));
        }
        push('string', start, index, tokenLine);
        continue;
      }
      if (/[0-9]/.test(source[index + 1] ?? '')) {
        const start = index;
        index += 2;
        while (index < source.length && /[0-9]/.test(source[index])) index += 1;
        push('word', start, index, line);
        continue;
      }
    }

    if (/[0-9]/.test(char)) {
      const start = index;
      while (index < source.length && /[0-9]/.test(source[index])) index += 1;
      if (source[index] === '.' && /[0-9]/.test(source[index + 1] ?? '')) {
        index += 1;
        while (index < source.length && /[0-9]/.test(source[index])) index += 1;
      }
      push('number', start, index, line);
      continue;
    }

    if (/[A-Za-z_\u0080-\uffff]/.test(char)) {
      const start = index;
      while (index < source.length && /[A-Za-z0-9_$\u0080-\uffff]/.test(source[index])) index += 1;
      push('word', start, index, line);
      continue;
    }

    push('punct', index, index + 1, line);
    index += 1;
  }

  return tokens;
}

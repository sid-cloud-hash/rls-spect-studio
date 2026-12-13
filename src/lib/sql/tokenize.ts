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

const DOLLAR_DELIMITER_RE = /\$([A-Za-z_][A-Za-z0-9_]*)?\$/y;
const IDENTIFIER_CHAR_RE = /[A-Za-z0-9_$\u0080-\uffff]/;
const IDENTIFIER_START_RE = /[A-Za-z_\u0080-\uffff]/;

function dollarDelimiterAt(text: string, index: number): string | null {
  // A `$` that continues an identifier (`a$b$`) or a number never opens a dollar quote.
  if (index > 0 && IDENTIFIER_CHAR_RE.test(text[index - 1])) return null;
  DOLLAR_DELIMITER_RE.lastIndex = index;
  const match = DOLLAR_DELIMITER_RE.exec(text);
  return match ? match[0] : null;
}

/** First letters of CREATE [OR REPLACE] FUNCTION|PROCEDURE, as psql tracks them. */
function isRoutineHeader(words: string[]): boolean {
  const [a, b, c, d] = words;
  if (a !== 'create') return false;
  if (b === 'function' || b === 'procedure') return true;
  return b === 'or' && c === 'replace' && (d === 'function' || d === 'procedure');
}

function escapePrefixedString(text: string, quoteIndex: number): boolean {
  const previous = text[quoteIndex - 1];
  if (previous !== 'E' && previous !== 'e') return false;
  const before = quoteIndex >= 2 ? text[quoteIndex - 2] : undefined;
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
  // psql's heuristic: inside CREATE FUNCTION/PROCEDURE, BEGIN (ATOMIC) ... END and
  // nested CASE ... END keep semicolons inside the statement.
  let headerWords: string[] = [];
  let parenDepth = 0;
  let beginDepth = 0;

  const finish = () => {
    const trimmed = buffer.trimEnd();
    if (trimmed.length > 0) {
      statements.push({
        file,
        index: statements.length + 1,
        line: statementLine,
        text: trimmed,
      });
    }
    buffer = '';
    active = false;
    headerWords = [];
    parenDepth = 0;
    beginDepth = 0;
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

    if (!active && char === '\\') {
      // psql meta-command such as \set or \i: it ends at the newline, not at a semicolon.
      const commandLine = line;
      let end = index;
      while (end < text.length && text[end] !== '\n') end += 1;
      const command = text.slice(index, Math.min(end, index + 40)).trim();
      warnings.push(`${file}:${commandLine}: psql meta-command ${command} was skipped`);
      index = end;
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

    if (char === ';' && beginDepth === 0) {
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

    if (IDENTIFIER_START_RE.test(char) && !(index > 0 && IDENTIFIER_CHAR_RE.test(text[index - 1]))) {
      const start = index;
      while (index < text.length && IDENTIFIER_CHAR_RE.test(text[index])) index += 1;
      const word = text.slice(start, index);
      buffer += word;
      const lower = word.toLowerCase();
      if (headerWords.length < 4) headerWords.push(lower);
      if (parenDepth === 0 && isRoutineHeader(headerWords)) {
        if (lower === 'begin') beginDepth += 1;
        else if (lower === 'case' && beginDepth > 0) beginDepth += 1;
        else if (lower === 'end' && beginDepth > 0) beginDepth -= 1;
      }
      continue;
    }

    if (char === '(') parenDepth += 1;
    if (char === ')' && parenDepth > 0) parenDepth -= 1;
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

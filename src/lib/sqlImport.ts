import { splitSqlStatements, tokenizeStatement, type SqlStatement, type SqlToken } from './sql/tokenize';
import type {
  ImportedColumn,
  ImportedForeignKey,
  ImportedInventory,
  ImportedPolicy,
  ImportedPolicyCommand,
  ImportedPolicyEvent,
  ImportedPolicyMode,
  ImportedRlsState,
  ImportedStatement,
  ImportedStatementStatus,
  ImportedTable,
  ImportedView,
  MigrationFileInput,
  ParseMigrationResult,
  PolicySuggestion,
  SourceLocation,
} from './types';

export const SQL_IMPORT_LIMITS = {
  maxFiles: 20,
  maxFileBytes: 512 * 1024,
  maxTotalBytes: 2 * 1024 * 1024,
  maxStatements: 5000,
  maxExpressionChars: 2000,
} as const;

const POLICY_COMMANDS: ImportedPolicyCommand[] = ['ALL', 'SELECT', 'INSERT', 'UPDATE', 'DELETE'];
const POLICY_MODES: ImportedPolicyMode[] = ['PERMISSIVE', 'RESTRICTIVE'];
const COLUMN_CONSTRAINTS = new Set([
  'PRIMARY',
  'NOT',
  'NULL',
  'DEFAULT',
  'UNIQUE',
  'CHECK',
  'REFERENCES',
  'CONSTRAINT',
  'GENERATED',
  'COLLATE',
  'IDENTITY',
]);
const POLICY_CLAUSES = new Set(['AS', 'FOR', 'TO', 'USING', 'WITH']);

/** Reads a token by position. Out-of-range positions return undefined, which the type now says. */
function tokenAt(tokens: readonly SqlToken[], index: number): SqlToken | undefined {
  return index >= 0 && index < tokens.length ? tokens[index] : undefined;
}

function isWord(token: SqlToken | undefined, word: string): boolean {
  return token?.kind === 'word' && token.value.toUpperCase() === word;
}

function isPunct(token: SqlToken | undefined, value: string): boolean {
  return token?.kind === 'punct' && token.value === value;
}

function normalizeName(token: SqlToken): string {
  return token.quoted ? token.value : token.value.toLowerCase();
}

function normalizeExpression(raw: string): { value: string; truncated: boolean } {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= SQL_IMPORT_LIMITS.maxExpressionChars) {
    return { value: collapsed, truncated: false };
  }
  return {
    value: `${collapsed.slice(0, SQL_IMPORT_LIMITS.maxExpressionChars)}…`,
    truncated: true,
  };
}

function normalizeRole(token: SqlToken): string {
  const name = normalizeName(token);
  return name.toUpperCase() === 'PUBLIC' ? 'PUBLIC' : name;
}

function locationOf(statement: SqlStatement): SourceLocation {
  return { file: statement.file, line: statement.line, statement: statement.index };
}

interface QualifiedName {
  schema: string;
  name: string;
  next: number;
}

function readQualifiedName(
  tokens: SqlToken[],
  index: number,
  defaultSchema = 'public',
): QualifiedName | null {
  const first = tokenAt(tokens, index);
  if (!first || (first.kind !== 'word' && first.kind !== 'identifier')) return null;
  let schema = defaultSchema;
  let nameToken = first;
  let next = index + 1;
  if (isPunct(tokens[next], '.')) {
    const second = tokenAt(tokens, next + 1);
    if (!second || (second.kind !== 'word' && second.kind !== 'identifier')) return null;
    schema = normalizeName(first);
    nameToken = second;
    next += 2;
  }
  return { schema, name: normalizeName(nameToken), next };
}

function findClosingParen(tokens: SqlToken[], openIndex: number): number {
  let depth = 0;
  for (let index = openIndex; index < tokens.length; index += 1) {
    if (isPunct(tokens[index], '(')) depth += 1;
    if (isPunct(tokens[index], ')')) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function readParenthesized(source: string, tokens: SqlToken[], index: number) {
  if (!isPunct(tokens[index], '(')) return null;
  const close = findClosingParen(tokens, index);
  if (close === -1) return null;
  const raw = source.slice(tokens[index].end, tokens[close].start);
  const normalized = normalizeExpression(raw);
  return { ...normalized, next: close + 1 };
}

interface MutableTable {
  schema: string;
  name: string;
  displayName: string;
  columns: ImportedColumn[];
  columnsComplete: boolean;
  primaryKey: string[];
  foreignKeys: ImportedForeignKey[];
  rls: ImportedRlsState;
  rlsLocations: SourceLocation[];
  forced: boolean;
  definedInFiles: boolean;
  policies: Map<string, ImportedPolicy>;
  locations: SourceLocation[];
}

const SERIAL_TYPES = new Set(['smallserial', 'serial', 'bigserial', 'serial2', 'serial4', 'serial8']);

function readIdentifierList(
  tokens: SqlToken[],
  openIndex: number,
): { names: string[]; next: number } | null {
  if (!isPunct(tokens[openIndex], '(')) return null;
  const close = findClosingParen(tokens, openIndex);
  if (close === -1) return null;
  const names: string[] = [];
  for (let index = openIndex + 1; index < close; index += 1) {
    const token = tokens[index];
    if (token.kind === 'word' || token.kind === 'identifier') names.push(normalizeName(token));
  }
  return names.length > 0 ? { names, next: close + 1 } : null;
}

function readForeignKey(
  tokens: SqlToken[],
  columnIndex: number,
  columns: string[],
): { foreignKey: ImportedForeignKey; next: number } | null {
  if (!isWord(tokens[columnIndex], 'REFERENCES')) return null;
  const qualified = readQualifiedName(tokens, columnIndex + 1);
  if (!qualified) return null;
  const referenced = readIdentifierList(tokens, qualified.next);
  if (!referenced) {
    // `REFERENCES auth.users` with no column list targets the primary key.
    const isAuthUsers = qualified.schema === 'auth' && qualified.name === 'users';
    return {
      foreignKey: {
        columns,
        referencedSchema: qualified.schema,
        referencedTable: qualified.name,
        referencedColumns: isAuthUsers ? ['id'] : [],
      },
      next: qualified.next,
    };
  }
  return {
    foreignKey: {
      columns,
      referencedSchema: qualified.schema,
      referencedTable: qualified.name,
      referencedColumns: referenced.names,
    },
    next: referenced.next,
  };
}

function readTableConstraint(
  item: SqlToken[],
): { primaryKey?: string[]; foreignKey?: ImportedForeignKey } | null {
  let index = 0;
  if (isWord(item[index], 'CONSTRAINT')) index += 2;
  if (isWord(item[index], 'PRIMARY') && isWord(item[index + 1], 'KEY')) {
    const list = readIdentifierList(item, index + 2);
    return list ? { primaryKey: list.names } : null;
  }
  if (isWord(item[index], 'FOREIGN') && isWord(item[index + 1], 'KEY')) {
    const columns = readIdentifierList(item, index + 2);
    if (!columns) return null;
    const foreign = readForeignKey(item, columns.next, columns.names);
    return foreign ? { foreignKey: foreign.foreignKey } : null;
  }
  return null;
}

interface ParsedColumnDefinition {
  column: ImportedColumn;
  primaryKey: string[];
  foreignKey?: ImportedForeignKey;
}

function parseColumnDefinition(
  item: SqlToken[],
  source: string,
): ParsedColumnDefinition | null {
  const head = tokenAt(item, 0);
  if (!head || (head.kind !== 'word' && head.kind !== 'identifier')) return null;
  let typeEnd = 1;
  let innerDepth = 0;
  while (typeEnd < item.length) {
    const token = item[typeEnd];
    if (isPunct(token, '(')) innerDepth += 1;
    if (isPunct(token, ')')) innerDepth -= 1;
    if (
      innerDepth === 0 &&
      token.kind === 'word' &&
      COLUMN_CONSTRAINTS.has(token.value.toUpperCase())
    ) {
      break;
    }
    typeEnd += 1;
  }
  if (typeEnd <= 1) return null;

  const type = source
    .slice(item[1].start, item[typeEnd - 1].end)
    .replace(/\s+/g, ' ')
    .trim();
  if (!type) return null;

  let nullable = true;
  let hasDefault = false;
  let generated = false;
  let generatedIdentity = false;
  let inlinePrimaryKey = false;
  let foreignKey: ImportedForeignKey | undefined;

  for (let index = typeEnd; index < item.length; index += 1) {
    const token = item[index];
    if (isWord(token, 'NOT') && isWord(item[index + 1], 'NULL')) {
      nullable = false;
      index += 1;
    } else if (isWord(token, 'NULL')) {
      nullable = true;
    } else if (isWord(token, 'PRIMARY') && isWord(item[index + 1], 'KEY')) {
      inlinePrimaryKey = true;
      nullable = false;
    } else if (isWord(token, 'DEFAULT')) {
      hasDefault = true;
    } else if (isWord(token, 'GENERATED')) {
      generated = true;
      hasDefault = true;
      for (let lookahead = index + 1; lookahead < item.length; lookahead += 1) {
        if (isWord(item[lookahead], 'IDENTITY')) {
          generatedIdentity = true;
          nullable = false;
          break;
        }
      }
    } else if (isWord(token, 'REFERENCES')) {
      const foreign = readForeignKey(item, index, [normalizeName(head)]);
      if (foreign) foreignKey = foreign.foreignKey;
    }
  }

  if (SERIAL_TYPES.has(type.toLowerCase())) {
    hasDefault = true;
    nullable = false;
  }
  if (generatedIdentity) nullable = false;

  return {
    column: { name: normalizeName(head), type, nullable, hasDefault, generated },
    primaryKey: inlinePrimaryKey ? [normalizeName(head)] : [],
    ...(foreignKey ? { foreignKey } : {}),
  };
}

function splitTableItems(tokens: SqlToken[], openIndex: number): SqlToken[][] | null {
  const close = findClosingParen(tokens, openIndex);
  if (close === -1) return null;
  const items: SqlToken[][] = [];
  let current: SqlToken[] = [];
  let depth = 0;
  for (let cursor = openIndex + 1; cursor < close; cursor += 1) {
    if (isPunct(tokens[cursor], '(')) depth += 1;
    if (isPunct(tokens[cursor], ')')) depth -= 1;
    if (depth === 0 && isPunct(tokens[cursor], ',')) {
      if (current.length > 0) items.push(current);
      current = [];
      continue;
    }
    current.push(tokens[cursor]);
  }
  if (current.length > 0) items.push(current);
  return items;
}

function splitTopLevelTokens(tokens: SqlToken[]): SqlToken[][] {
  const groups: SqlToken[][] = [];
  let current: SqlToken[] = [];
  let depth = 0;
  for (const token of tokens) {
    if (isPunct(token, '(')) depth += 1;
    if (isPunct(token, ')')) depth -= 1;
    if (depth === 0 && isPunct(token, ',')) {
      if (current.length > 0) groups.push(current);
      current = [];
      continue;
    }
    current.push(token);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

function applyPrimaryKey(table: MutableTable, primaryKey: string[]): boolean {
  if (table.primaryKey.length > 0 && table.primaryKey.join(',') !== primaryKey.join(',')) return false;
  table.primaryKey = primaryKey;
  for (const column of table.columns) {
    if (primaryKey.includes(column.name)) column.nullable = false;
  }
  return true;
}

/** The schema an unqualified CREATE uses: the first path entry, skipping "$user" and system schemas. */
function firstSearchSchema(names: string[]): string {
  return (
    names.find(
      (name) => name !== '' && name !== '$user' && name !== 'pg_catalog' && !name.startsWith('pg_temp'),
    ) ?? 'public'
  );
}

/** Unescapes a plain '...' literal token; null for E'', dollar-quoted or other tokens. */
function plainStringValue(token: SqlToken | undefined): string | null {
  if (token?.kind !== 'string' || !token.value.startsWith("'") || !token.value.endsWith("'")) return null;
  return token.value.slice(1, -1).replace(/''/g, "'");
}

/**
 * set_config's list syntax: comma-separated, "quoted" names kept exactly, others lowercased.
 * shortcut: a quoted name containing a comma is split; upgrade to a quote-aware scan if that appears.
 */
function splitSearchPathList(value: string): string[] {
  return value.split(',').map((part) => {
    const name = part.trim();
    return name.length >= 2 && name.startsWith('"') && name.endsWith('"')
      ? name.slice(1, -1).replace(/""/g, '"')
      : name.toLowerCase();
  });
}

function displayNameFor(schema: string, name: string): string {
  return schema === 'public' ? name : `${schema}.${name}`;
}

function tableKey(schema: string, name: string): string {
  return `${schema}\u0000${name}`;
}

export function parseMigrationFiles(files: MigrationFileInput[]): ParseMigrationResult {
  const errors: string[] = [];

  if (files.length === 0) errors.push('Add at least one .sql migration file.');
  if (files.length > SQL_IMPORT_LIMITS.maxFiles) {
    errors.push(
      `Too many files: at most ${SQL_IMPORT_LIMITS.maxFiles} .sql files can be imported at once.`,
    );
  }

  let totalBytes = 0;
  const seenNames = new Set<string>();
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith('.sql')) {
      errors.push(`“${file.name}” is not a .sql file. Only .sql migration files are supported.`);
    }
    if (seenNames.has(file.name.toLowerCase())) {
      errors.push(`“${file.name}” is selected more than once; file names must stay unique for provenance.`);
    }
    seenNames.add(file.name.toLowerCase());
    if (file.size > SQL_IMPORT_LIMITS.maxFileBytes) {
      errors.push(
        `“${file.name}” is larger than ${SQL_IMPORT_LIMITS.maxFileBytes / 1024} KB and was not read.`,
      );
    }
    if (file.size > 0 && file.text.includes('\u0000')) {
      errors.push(`“${file.name}” appears to be binary (contains a NUL character) and was not read.`);
    }
    totalBytes += file.size;
  }
  if (totalBytes > SQL_IMPORT_LIMITS.maxTotalBytes) {
    errors.push(
      `The combined file size is larger than ${SQL_IMPORT_LIMITS.maxTotalBytes / (1024 * 1024)} MB.`,
    );
  }

  const warnings: string[] = [];
  const split: { file: MigrationFileInput; statements: SqlStatement[] }[] = [];
  for (const file of files) {
    const result = splitSqlStatements(file.name, file.text);
    warnings.push(...result.warnings);
    split.push({ file, statements: result.statements });
  }

  const totalStatements = split.reduce((total, item) => total + item.statements.length, 0);
  if (totalStatements === 0 && errors.length === 0) {
    errors.push('No SQL statements were found in the selected files.');
  }
  if (totalStatements > SQL_IMPORT_LIMITS.maxStatements) {
    errors.push(
      `Too many statements: at most ${SQL_IMPORT_LIMITS.maxStatements} SQL statements can be analysed at once.`,
    );
  }
  if (errors.length > 0) return { inventory: null, errors };

  const tables = new Map<string, MutableTable>();
  const policyEvents: ImportedPolicyEvent[] = [];
  // Schema for unqualified table names; follows search_path statements and resets per file.
  // shortcut: lookups use only this schema, not PostgreSQL's per-schema search; a miss surfaces as an incomplete-migration warning.
  let searchSchema = 'public';
  const statements: ImportedStatement[] = [];
  const views = new Map<string, ImportedView>();

  const ensureTable = (schema: string, name: string, location: SourceLocation): MutableTable => {
    const key = tableKey(schema, name);
    let table = tables.get(key);
    if (!table) {
      table = {
        schema,
        name,
        displayName: displayNameFor(schema, name),
        columns: [],
        columnsComplete: false,
        primaryKey: [],
        foreignKeys: [],
        rls: 'not-found',
        rlsLocations: [],
        forced: false,
        definedInFiles: false,
        policies: new Map(),
        locations: [],
      };
      tables.set(key, table);
    }
    if (!table.locations.some((item) => item.file === location.file && item.statement === location.statement)) {
      table.locations.push(location);
    }
    return table;
  };

  const record = (
    statement: SqlStatement,
    kind: string,
    status: ImportedStatementStatus,
    summary: string,
  ) => {
    statements.push({ location: locationOf(statement), kind, status, summary });
    if (status === 'unsupported') {
      warnings.push(
        `${statement.file}:${statement.line}: unsupported statement (${kind}) — needs review.`,
      );
    }
  };


  /** Reads `security_invoker` from a `(name = value, ...)` option list. */
  const readSecurityInvoker = (tokens: SqlToken[], openIndex: number): boolean | null => {
    if (!isPunct(tokens[openIndex], '(')) return null;
    const close = findClosingParen(tokens, openIndex);
    if (close === -1) return null;
    for (let index = openIndex + 1; index < close; index += 1) {
      if (!isWord(tokens[index], 'SECURITY_INVOKER')) continue;
      let valueIndex = index + 1;
      if (isPunct(tokens[valueIndex], '=')) valueIndex += 1;
      const value = tokenAt(tokens, valueIndex);
      if (!value || isPunct(value, ',') || isPunct(value, ')')) return true;
      const text = value.value.toLowerCase().replace(/'/g, '');
      return ['true', 'on', '1', 'yes'].includes(text);
    }
    return null;
  };

  const parseCreateView = (statement: SqlStatement, tokens: SqlToken[], index: number, materialized: boolean) => {
    let cursor = index;
    if (isWord(tokens[cursor], 'IF') && isWord(tokens[cursor + 1], 'NOT') && isWord(tokens[cursor + 2], 'EXISTS')) {
      cursor += 3;
    }
    const qualified = readQualifiedName(tokens, cursor, searchSchema);
    if (!qualified) {
      record(statement, 'CREATE VIEW', 'warning', 'Could not read the view name.');
      return;
    }
    cursor = qualified.next;
    if (isPunct(tokens[cursor], '(')) {
      const close = findClosingParen(tokens, cursor);
      cursor = close === -1 ? cursor : close + 1;
    }
    let securityInvoker = false;
    if (isWord(tokens[cursor], 'WITH')) {
      securityInvoker = readSecurityInvoker(tokens, cursor + 1) ?? false;
    }
    const sources: string[] = [];
    for (let position = cursor; position < tokens.length; position += 1) {
      if (!isWord(tokens[position], 'FROM') && !isWord(tokens[position], 'JOIN')) continue;
      let start = position + 1;
      if (isWord(tokens[start], 'ONLY') || isWord(tokens[start], 'LATERAL')) start += 1;
      const source = readQualifiedName(tokens, start, searchSchema);
      if (source) {
        const key = `${source.schema}.${source.name}`;
        if (!sources.includes(key)) sources.push(key);
      }
    }
    const key = tableKey(qualified.schema, qualified.name);
    views.set(key, {
      schema: qualified.schema,
      name: qualified.name,
      displayName: displayNameFor(qualified.schema, qualified.name),
      materialized,
      securityInvoker: materialized ? false : securityInvoker,
      sources,
      location: locationOf(statement),
    });
    record(
      statement,
      materialized ? 'CREATE MATERIALIZED VIEW' : 'CREATE VIEW',
      'parsed',
      `View ${displayNameFor(qualified.schema, qualified.name)}${securityInvoker && !materialized ? ' (security_invoker)' : ''}.`,
    );
  };

  const parseAlterView = (statement: SqlStatement, tokens: SqlToken[]) => {
    let cursor = 2;
    if (isWord(tokens[cursor], 'IF') && isWord(tokens[cursor + 1], 'EXISTS')) cursor += 2;
    const qualified = readQualifiedName(tokens, cursor, searchSchema);
    const view = qualified ? views.get(tableKey(qualified.schema, qualified.name)) : undefined;
    if (qualified && view && isWord(tokens[qualified.next], 'SET')) {
      const value = readSecurityInvoker(tokens, qualified.next + 1);
      if (value !== null && !view.materialized) view.securityInvoker = value;
    }
    record(statement, 'ALTER VIEW', 'parsed', 'View change (only security_invoker is modelled).');
  };

  const NOT_RLS_RELEVANT = [
    ['GRANT'],
    ['REVOKE'],
    ['COMMENT'],
    ['CREATE', 'INDEX'],
    ['CREATE', 'UNIQUE'],
    ['CREATE', 'EXTENSION'],
    ['CREATE', 'SEQUENCE'],
    ['CREATE', 'TYPE'],
    ['CREATE', 'SCHEMA'],
    ['CREATE', 'DOMAIN'],
    ['ALTER', 'SEQUENCE'],
    ['ALTER', 'DEFAULT'],
    ['ALTER', 'TYPE'],
    ['ALTER', 'SCHEMA'],
    ['DROP', 'INDEX'],
    ['DROP', 'TYPE'],
    ['DROP', 'SEQUENCE'],
  ];

  const parseCreateTable = (statement: SqlStatement, tokens: SqlToken[]) => {
    let index = 1;
    while (
      isWord(tokens[index], 'UNLOGGED') ||
      isWord(tokens[index], 'TEMP') ||
      isWord(tokens[index], 'TEMPORARY')
    ) {
      index += 1;
    }
    if (!isWord(tokens[index], 'TABLE')) {
      record(statement, 'CREATE', 'unsupported', 'CREATE variant is not supported for static import.');
      return;
    }
    index += 1;
    if (isWord(tokens[index], 'IF') && isWord(tokens[index + 1], 'NOT') && isWord(tokens[index + 2], 'EXISTS')) {
      index += 3;
    }
    const qualified = readQualifiedName(tokens, index, searchSchema);
    if (!qualified) {
      record(statement, 'CREATE TABLE', 'warning', 'Could not read the table name.');
      return;
    }
    if (!isPunct(tokens[qualified.next], '(')) {
      record(statement, 'CREATE TABLE', 'warning', `Table ${qualified.name} has no readable column list.`);
      return;
    }
    const close = findClosingParen(tokens, qualified.next);
    if (close === -1) {
      record(
        statement,
        'CREATE TABLE',
        'warning',
        `Table ${qualified.name} is missing a closing parenthesis — needs review.`,
      );
      return;
    }

    const items = splitTableItems(tokens, qualified.next);
    if (!items) {
      record(statement, 'CREATE TABLE', 'warning', `Table ${qualified.name} could not be read.`);
      return;
    }

    const columns: ImportedColumn[] = [];
    const foreignKeys: ImportedForeignKey[] = [];
    let declaredPrimaryKey: string[] = [];
    let columnWarning = false;
    for (const item of items) {
      const head = tokenAt(item, 0);
      if (!head) continue;
      if (head.kind === 'word' && ['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN', 'EXCLUDE', 'LIKE'].includes(head.value.toUpperCase())) {
        if (head.value.toUpperCase() === 'LIKE') columnWarning = true;
        const constraint = readTableConstraint(item);
        if (constraint?.primaryKey) {
          if (declaredPrimaryKey.length === 0) declaredPrimaryKey = constraint.primaryKey;
          else if (declaredPrimaryKey.join(',') !== constraint.primaryKey.join(',')) columnWarning = true;
        }
        if (constraint?.foreignKey) foreignKeys.push(constraint.foreignKey);
        continue;
      }
      const parsed = parseColumnDefinition(item, statement.text);
      if (!parsed) {
        columnWarning = true;
        continue;
      }
      if (columns.some((column) => column.name === parsed.column.name)) {
        columnWarning = true;
        continue;
      }
      columns.push(parsed.column);
      if (parsed.primaryKey.length > 0) {
        if (declaredPrimaryKey.length === 0) declaredPrimaryKey = parsed.primaryKey;
        else if (declaredPrimaryKey.join(',') !== parsed.primaryKey.join(',')) columnWarning = true;
      }
      if (parsed.foreignKey) foreignKeys.push(parsed.foreignKey);
    }

    const location = locationOf(statement);
    const table = ensureTable(qualified.schema, qualified.name, location);
    if (table.definedInFiles) {
      record(
        statement,
        'CREATE TABLE',
        'warning',
        `Table ${table.displayName} is declared more than once in the supplied files.`,
      );
      warnings.push(
        `${statement.file}:${statement.line}: duplicate CREATE TABLE for ${table.displayName}; the first definition was kept.`,
      );
      table.columnsComplete = false;
      return;
    }
    table.definedInFiles = true;
    table.columns = columns;
    table.foreignKeys = foreignKeys;
    table.columnsComplete = !columnWarning && columns.length > 0;
    if (declaredPrimaryKey.length > 0 && !applyPrimaryKey(table, declaredPrimaryKey)) {
      columnWarning = true;
      table.columnsComplete = false;
    }
    record(
      statement,
      'CREATE TABLE',
      columnWarning ? 'warning' : 'parsed',
      `Table ${table.displayName} (${columns.length} column${columns.length === 1 ? '' : 's'}).`,
    );
    if (columnWarning) {
      warnings.push(
        `${statement.file}:${statement.line}: one or more columns in ${table.displayName} could not be read — needs review.`,
      );
    }
  };

  const parseAlterTable = (statement: SqlStatement, tokens: SqlToken[]) => {
    let index = 2;
    if (isWord(tokens[index], 'IF') && isWord(tokens[index + 1], 'EXISTS')) index += 2;
    if (isWord(tokens[index], 'ONLY')) index += 1;
    const qualified = readQualifiedName(tokens, index, searchSchema);
    if (!qualified) {
      record(statement, 'ALTER TABLE', 'warning', 'Could not read the table name.');
      return;
    }
    const rest = tokens.slice(qualified.next);
    const location = locationOf(statement);
    const table = ensureTable(qualified.schema, qualified.name, location);

    let supported = true;
    const notes: string[] = [];
    const isRowLevelSecurity = (action: SqlToken[], index: number) =>
      action.length === index + 3 &&
      isWord(action[index], 'ROW') &&
      isWord(action[index + 1], 'LEVEL') &&
      isWord(action[index + 2], 'SECURITY');
    for (const action of splitTopLevelTokens(rest)) {
      const first = action[0];
      if ((isWord(first, 'ENABLE') || isWord(first, 'DISABLE')) && isRowLevelSecurity(action, 1)) {
        const state: ImportedRlsState = isWord(first, 'ENABLE') ? 'enabled' : 'disabled';
        table.rls = state;
        if (!table.rlsLocations.includes(location)) table.rlsLocations.push(location);
        notes.push(`ROW LEVEL SECURITY ${state.toUpperCase()}`);
        continue;
      }
      if (isWord(first, 'FORCE') && isRowLevelSecurity(action, 1)) {
        table.forced = true;
        notes.push('ROW LEVEL SECURITY FORCED');
        continue;
      }
      if (isWord(first, 'NO') && isWord(action[1], 'FORCE') && isRowLevelSecurity(action, 2)) {
        table.forced = false;
        notes.push('ROW LEVEL SECURITY NO FORCE');
        continue;
      }
      if (isWord(first, 'OWNER') && isWord(action[1], 'TO') && action.length === 3) {
        notes.push('owner changed (no column or policy effect)');
        continue;
      }
      if (isWord(first, 'ADD')) {
        let index = 1;
        if (isWord(action[index], 'COLUMN')) index += 1;
        if (
          isWord(action[index], 'IF') &&
          isWord(action[index + 1], 'NOT') &&
          isWord(action[index + 2], 'EXISTS')
        ) {
          index += 3;
        }
        if (isWord(action[index], 'CONSTRAINT')) {
          index += 1;
          if (
            action[index] &&
            (action[index].kind === 'word' || action[index].kind === 'identifier')
          ) {
            index += 1;
          }
        }
        if (isWord(action[index], 'PRIMARY') && isWord(action[index + 1], 'KEY')) {
          const list = readIdentifierList(action, index + 2);
          if (!list || !applyPrimaryKey(table, list.names)) {
            supported = false;
          } else {
            notes.push(`added primary key (${list.names.join(', ')})`);
          }
          continue;
        }
        if (isWord(action[index], 'FOREIGN') && isWord(action[index + 1], 'KEY')) {
          const columns = readIdentifierList(action, index + 2);
          const foreign = columns ? readForeignKey(action, columns.next, columns.names) : null;
          if (!foreign) {
            supported = false;
          } else {
            table.foreignKeys.push(foreign.foreignKey);
            notes.push(`added foreign key on (${foreign.foreignKey.columns.join(', ')})`);
          }
          continue;
        }
        const parsed = parseColumnDefinition(action.slice(index), statement.text);
        if (!parsed || table.columns.some((column) => column.name === parsed.column.name)) {
          supported = false;
          continue;
        }
        table.columns.push(parsed.column);
        if (parsed.foreignKey) table.foreignKeys.push(parsed.foreignKey);
        if (parsed.primaryKey.length > 0 && !applyPrimaryKey(table, parsed.primaryKey)) {
          supported = false;
        }
        notes.push(`added column ${parsed.column.name}`);
        continue;
      }
      if (isWord(first, 'ALTER')) {
        let index = 1;
        if (isWord(action[index], 'COLUMN')) index += 1;
        const columnToken = tokenAt(action, index);
        const column =
          columnToken && (columnToken.kind === 'word' || columnToken.kind === 'identifier')
            ? table.columns.find((item) => item.name === normalizeName(columnToken))
            : undefined;
        const change = action[index + 1];
        if (!column) {
          supported = false;
          continue;
        }
        if (isWord(change, 'SET') && isWord(action[index + 2], 'NOT')) {
          if (!isWord(action[index + 3], 'NULL')) {
            supported = false;
            continue;
          }
          column.nullable = false;
          notes.push(`set ${column.name} NOT NULL`);
        } else if (isWord(change, 'DROP') && isWord(action[index + 2], 'NOT')) {
          if (!isWord(action[index + 3], 'NULL')) {
            supported = false;
            continue;
          }
          column.nullable = true;
          notes.push(`dropped NOT NULL on ${column.name}`);
        } else if (isWord(change, 'SET') && isWord(action[index + 2], 'DEFAULT')) {
          column.hasDefault = true;
          notes.push(`set a default on ${column.name}`);
        } else if (isWord(change, 'DROP') && isWord(action[index + 2], 'DEFAULT')) {
          column.hasDefault = false;
          notes.push(`dropped the default on ${column.name}`);
        } else {
          supported = false;
        }
        continue;
      }
      supported = false;
    }

    if (!supported) table.columnsComplete = false;
    record(
      statement,
      'ALTER TABLE',
      supported ? 'parsed' : 'unsupported',
      supported
        ? `${table.displayName}: ${notes.join('; ') || 'table altered'}.`
        : `ALTER TABLE ${table.displayName} contains a change that is not modelled — fixture metadata is incomplete.`,
    );
  };

  const parseCreatePolicy = (statement: SqlStatement, tokens: SqlToken[]) => {
    let index = 2;
    if (isWord(tokens[index], 'IF') && isWord(tokens[index + 1], 'NOT') && isWord(tokens[index + 2], 'EXISTS')) {
      index += 3;
    }
    const nameToken = tokenAt(tokens, index);
    if (!nameToken || (nameToken.kind !== 'word' && nameToken.kind !== 'identifier')) {
      record(statement, 'CREATE POLICY', 'warning', 'Could not read the policy name.');
      return;
    }
    const policyName = normalizeName(nameToken);
    index += 1;
    if (!isWord(tokens[index], 'ON')) {
      record(statement, 'CREATE POLICY', 'warning', `Policy ${policyName} is missing ON <table>.`);
      return;
    }
    index += 1;
    const qualified = readQualifiedName(tokens, index, searchSchema);
    if (!qualified) {
      record(statement, 'CREATE POLICY', 'warning', `Policy ${policyName} has no readable target table.`);
      return;
    }
    index = qualified.next;

    let command: ImportedPolicyCommand = 'ALL';
    let mode: ImportedPolicyMode = 'PERMISSIVE';
    let roles: string[] = ['PUBLIC'];
    let using: string | null = null;
    let withCheck: string | null = null;
    let truncated = false;
    let needsReview = false;

    while (index < tokens.length) {
      const token = tokens[index];
      if (isWord(token, 'AS')) {
        const next = tokenAt(tokens, index + 1);
        if (next?.kind === 'word' && POLICY_MODES.includes(next.value.toUpperCase() as ImportedPolicyMode)) {
          mode = next.value.toUpperCase() as ImportedPolicyMode;
          index += 2;
        } else {
          needsReview = true;
          index += 1;
        }
        continue;
      }
      if (isWord(token, 'FOR')) {
        const next = tokenAt(tokens, index + 1);
        if (next?.kind === 'word' && POLICY_COMMANDS.includes(next.value.toUpperCase() as ImportedPolicyCommand)) {
          command = next.value.toUpperCase() as ImportedPolicyCommand;
          index += 2;
        } else {
          needsReview = true;
          index += 1;
        }
        continue;
      }
      if (isWord(token, 'TO')) {
        index += 1;
        const parsedRoles: string[] = [];
        while (index < tokens.length) {
          const roleToken = tokens[index];
          if (roleToken.kind !== 'word' && roleToken.kind !== 'identifier') break;
          if (roleToken.kind === 'word' && POLICY_CLAUSES.has(roleToken.value.toUpperCase())) break;
          parsedRoles.push(normalizeRole(roleToken));
          index += 1;
          if (isPunct(tokens[index], ',')) {
            index += 1;
            continue;
          }
          break;
        }
        if (parsedRoles.length > 0) roles = parsedRoles;
        else needsReview = true;
        continue;
      }
      if (isWord(token, 'USING')) {
        const expression = readParenthesized(statement.text, tokens, index + 1);
        if (!expression) {
          needsReview = true;
          index += 1;
        } else {
          using = expression.value;
          truncated = truncated || expression.truncated;
          index = expression.next;
        }
        continue;
      }
      if (isWord(token, 'WITH')) {
        if (isWord(tokens[index + 1], 'CHECK')) {
          const expression = readParenthesized(statement.text, tokens, index + 2);
          if (!expression) {
            needsReview = true;
            index += 2;
          } else {
            withCheck = expression.value;
            truncated = truncated || expression.truncated;
            index = expression.next;
          }
        } else {
          needsReview = true;
          index += 1;
        }
        continue;
      }
      needsReview = true;
      index += 1;
    }

    const location = locationOf(statement);
    const table = ensureTable(qualified.schema, qualified.name, location);
    if (!table.definedInFiles) {
      warnings.push(
        `${statement.file}:${statement.line}: policy ${policyName} targets ${table.displayName}, which is not defined in the supplied files (incomplete migration set?).`,
      );
    }
    const key = policyName;
    const duplicate = table.policies.has(key);
    const policy: ImportedPolicy = {
      id: `${table.displayName}.${policyName}`,
      schema: table.schema,
      table: table.name,
      name: policyName,
      command,
      roles,
      mode,
      using,
      withCheck,
      expressionsTruncated: truncated,
      location,
    };
    table.policies.set(key, policy);
    policyEvents.push({
      action: 'created',
      policyName,
      schema: table.schema,
      table: table.name,
      location,
      note: duplicate ? 'Replaced a policy with the same name.' : 'Created in the supplied files.',
    });
    if (duplicate) {
      needsReview = true;
      warnings.push(
        `${statement.file}:${statement.line}: CREATE POLICY ${policyName} reuses a policy name already active on ${table.displayName} — needs review.`,
      );
    }
    record(
      statement,
      'CREATE POLICY',
      needsReview ? 'warning' : 'parsed',
      `${policyName} on ${table.displayName} (${mode} ${command}${roles.length ? `, ${roles.join(', ')}` : ''}).`,
    );
  };

  const parseAlterPolicy = (statement: SqlStatement, tokens: SqlToken[]) => {
    let index = 2;
    const nameToken = tokenAt(tokens, index);
    if (!nameToken || (nameToken.kind !== 'word' && nameToken.kind !== 'identifier')) {
      record(statement, 'ALTER POLICY', 'warning', 'Could not read the policy name.');
      return;
    }
    const policyName = normalizeName(nameToken);
    index += 1;
    if (!isWord(tokens[index], 'ON')) {
      record(statement, 'ALTER POLICY', 'warning', `Policy ${policyName} is missing ON <table>.`);
      return;
    }
    index += 1;
    const qualified = readQualifiedName(tokens, index, searchSchema);
    if (!qualified) {
      record(statement, 'ALTER POLICY', 'warning', `Policy ${policyName} has no readable target table.`);
      return;
    }
    index = qualified.next;
    const table = tables.get(tableKey(qualified.schema, qualified.name));
    const policy = table?.policies.get(policyName);
    if (!table || !policy) {
      warnings.push(
        `${statement.file}:${statement.line}: ALTER POLICY ${policyName} targets a policy not present in the supplied files (incomplete migration set?).`,
      );
      record(
        statement,
        'ALTER POLICY',
        'warning',
        `Policy ${policyName} was not found on ${displayNameFor(qualified.schema, qualified.name)}.`,
      );
      return;
    }

    let renamedTo: string | null = null;
    let needsReview = false;
    while (index < tokens.length) {
      const token = tokens[index];
      if (isWord(token, 'TO')) {
        index += 1;
        const parsedRoles: string[] = [];
        while (index < tokens.length) {
          const roleToken = tokens[index];
          if (roleToken.kind !== 'word' && roleToken.kind !== 'identifier') break;
          if (roleToken.kind === 'word' && POLICY_CLAUSES.has(roleToken.value.toUpperCase())) break;
          parsedRoles.push(normalizeRole(roleToken));
          index += 1;
          if (isPunct(tokens[index], ',')) {
            index += 1;
            continue;
          }
          break;
        }
        if (parsedRoles.length > 0) policy.roles = parsedRoles;
        else needsReview = true;
        continue;
      }
      if (isWord(token, 'USING')) {
        const expression = readParenthesized(statement.text, tokens, index + 1);
        if (!expression) {
          needsReview = true;
          index += 1;
        } else {
          policy.using = expression.value;
          policy.expressionsTruncated = policy.expressionsTruncated || expression.truncated;
          index = expression.next;
        }
        continue;
      }
      if (isWord(token, 'WITH')) {
        if (isWord(tokens[index + 1], 'CHECK')) {
          const expression = readParenthesized(statement.text, tokens, index + 2);
          if (!expression) {
            needsReview = true;
            index += 2;
          } else {
            policy.withCheck = expression.value;
            policy.expressionsTruncated = policy.expressionsTruncated || expression.truncated;
            index = expression.next;
          }
        } else {
          needsReview = true;
          index += 1;
        }
        continue;
      }
      if (isWord(token, 'RENAME')) {
        if (isWord(tokens[index + 1], 'TO')) {
          const next = tokenAt(tokens, index + 2);
          if (next && (next.kind === 'word' || next.kind === 'identifier')) {
            renamedTo = normalizeName(next);
            index += 3;
          } else {
            needsReview = true;
            index += 1;
          }
        } else {
          needsReview = true;
          index += 1;
        }
        continue;
      }
      needsReview = true;
      index += 1;
    }

    const location = locationOf(statement);
    policy.location = location;
    if (renamedTo && renamedTo !== policyName) {
      const collision = table.policies.has(renamedTo);
      table.policies.delete(policyName);
      policy.name = renamedTo;
      policy.id = `${table.displayName}.${renamedTo}`;
      table.policies.set(renamedTo, policy);
      if (collision) {
        needsReview = true;
        warnings.push(
          `${statement.file}:${statement.line}: RENAME POLICY ${policyName} collides with an existing policy name on ${table.displayName}.`,
        );
      }
      policyEvents.push({
        action: 'renamed',
        policyName: renamedTo,
        schema: table.schema,
        table: table.name,
        location,
        note: `Renamed from ${policyName} in the supplied files.`,
      });
    } else {
      policyEvents.push({
        action: 'altered',
        policyName: policy.name,
        schema: table.schema,
        table: table.name,
        location,
        note: 'Altered in the supplied files.',
      });
    }
    record(
      statement,
      'ALTER POLICY',
      needsReview ? 'warning' : 'parsed',
      `Policy ${renamedTo ?? policyName} on ${table.displayName}.`,
    );
  };

  const parseDropPolicy = (statement: SqlStatement, tokens: SqlToken[]) => {
    let index = 2;
    let ifExists = false;
    if (isWord(tokens[index], 'IF') && isWord(tokens[index + 1], 'EXISTS')) {
      ifExists = true;
      index += 2;
    }
    const nameToken = tokenAt(tokens, index);
    if (!nameToken || (nameToken.kind !== 'word' && nameToken.kind !== 'identifier')) {
      record(statement, 'DROP POLICY', 'warning', 'Could not read the policy name.');
      return;
    }
    const policyName = normalizeName(nameToken);
    index += 1;
    if (!isWord(tokens[index], 'ON')) {
      record(statement, 'DROP POLICY', 'warning', `Policy ${policyName} is missing ON <table>.`);
      return;
    }
    index += 1;
    const qualified = readQualifiedName(tokens, index, searchSchema);
    if (!qualified) {
      record(statement, 'DROP POLICY', 'warning', `Policy ${policyName} has no readable target table.`);
      return;
    }
    const location = locationOf(statement);
    const table = tables.get(tableKey(qualified.schema, qualified.name));
    const existed = table?.policies.delete(policyName) ?? false;
    if (!existed) {
      if (!ifExists) {
        warnings.push(
          `${statement.file}:${statement.line}: DROP POLICY ${policyName} targets a policy not present in the supplied files (incomplete migration set?).`,
        );
        record(
          statement,
          'DROP POLICY',
          'warning',
          `Policy ${policyName} was not found on ${displayNameFor(qualified.schema, qualified.name)}.`,
        );
        return;
      }
      record(
        statement,
        'DROP POLICY',
        'parsed',
        `DROP POLICY IF EXISTS ${policyName} had no matching policy in the supplied files.`,
      );
      return;
    }
    policyEvents.push({
      action: 'dropped',
      policyName,
      schema: qualified.schema,
      table: qualified.name,
      location,
      note: 'Dropped in the supplied files.',
    });
    record(
      statement,
      'DROP POLICY',
      'parsed',
      `Policy ${policyName} dropped on ${displayNameFor(qualified.schema, qualified.name)}.`,
    );
  };

  const parseDropTable = (statement: SqlStatement, tokens: SqlToken[]) => {
    let index = 2;
    let ifExists = false;
    if (isWord(tokens[index], 'IF') && isWord(tokens[index + 1], 'EXISTS')) {
      ifExists = true;
      index += 2;
    }
    const location = locationOf(statement);
    const notes: string[] = [];
    let needsReview = false;
    for (;;) {
      const qualified = readQualifiedName(tokens, index, searchSchema);
      if (!qualified) {
        needsReview = true;
        break;
      }
      const key = tableKey(qualified.schema, qualified.name);
      const label = displayNameFor(qualified.schema, qualified.name);
      const table = tables.get(key);
      if (table) {
        tables.delete(key);
        for (const policy of table.policies.values()) {
          policyEvents.push({
            action: 'dropped',
            policyName: policy.name,
            schema: table.schema,
            table: table.name,
            location,
            note: `Dropped with DROP TABLE ${label} in the supplied files.`,
          });
        }
        notes.push(`${label} dropped with ${table.policies.size} ${table.policies.size === 1 ? 'policy' : 'policies'}`);
      } else if (ifExists) {
        notes.push(`${label} had no matching table in the supplied files`);
      } else {
        needsReview = true;
        notes.push(`${label} was not found in the supplied files`);
        warnings.push(
          `${statement.file}:${statement.line}: DROP TABLE ${label} targets a table not present in the supplied files (incomplete migration set?).`,
        );
      }
      index = qualified.next;
      if (!isPunct(tokens[index], ',')) break;
      index += 1;
    }
    if (isWord(tokens[index], 'CASCADE') || isWord(tokens[index], 'RESTRICT')) index += 1;
    if (index < tokens.length) needsReview = true;
    record(
      statement,
      'DROP TABLE',
      needsReview ? 'warning' : 'parsed',
      `${notes.join('; ') || 'Could not read the table name'}.`,
    );
  };

  const DO_DDL_WORDS = new Set(['policy', 'security', 'alter', 'create', 'drop', 'execute', 'grant', 'revoke']);
  const doBlocks: { words: Set<string>; statement: SqlStatement }[] = [];

  /**
   * DO bodies run procedural (often dynamic) SQL that is never modelled. If one
   * contains DDL keywords, every imported table it names is later marked
   * incomplete so neither the inventory nor the pgTAP export over-trusts it.
   */
  const parseDoBlock = (statement: SqlStatement) => {
    const words = new Set(statement.text.toLowerCase().match(/[a-z_][a-z0-9_$]*/g) ?? []);
    if ([...DO_DDL_WORDS].some((word) => words.has(word))) doBlocks.push({ words, statement });
    record(statement, 'DO', 'unsupported', 'DO block is not executed or modelled; tables it names need review.');
  };

  /** Path entries, or null when the value is not a literal the importer can read. */
  const applySearchPath = (statement: SqlStatement, kind: string, names: string[] | null) => {
    if (names === null) {
      record(statement, kind, 'warning', `search_path is not a literal; unqualified names still resolve to ${searchSchema}.`);
      warnings.push(
        `${statement.file}:${statement.line}: search_path is set to a non-literal value; unqualified table names still resolve to ${searchSchema} — needs review.`,
      );
      return;
    }
    searchSchema = firstSearchSchema(names);
    record(statement, kind, 'parsed', `search_path set; unqualified table names resolve to ${searchSchema}.`);
  };

  /**
   * SET [LOCAL | SESSION] search_path {TO | =} ..., RESET search_path and
   * SELECT [pg_catalog.]set_config('search_path', '...', ...). False for anything else.
   */
  const parseSearchPath = (statement: SqlStatement, tokens: SqlToken[]): boolean => {
    if (isWord(tokens[0], 'RESET')) {
      if (!isWord(tokens[1], 'SEARCH_PATH') || tokens.length !== 2) return false;
      applySearchPath(statement, 'RESET', ['public']);
      return true;
    }
    if (isWord(tokens[0], 'SET')) {
      let index = isWord(tokens[1], 'LOCAL') || isWord(tokens[1], 'SESSION') ? 2 : 1;
      if (!isWord(tokens[index], 'SEARCH_PATH')) return false;
      index += 1;
      if (!isWord(tokens[index], 'TO') && !isPunct(tokens[index], '=')) {
        applySearchPath(statement, 'SET', null);
        return true;
      }
      index += 1;
      if (isWord(tokens[index], 'DEFAULT') && tokens.length === index + 1) {
        applySearchPath(statement, 'SET', ['public']);
        return true;
      }
      const names: string[] = [];
      for (; index < tokens.length; index += 2) {
        const token = tokens[index];
        const literal = plainStringValue(token);
        if (literal !== null) names.push(literal);
        else if (token.kind === 'word' || token.kind === 'identifier') names.push(normalizeName(token));
        else break;
        if (index + 1 < tokens.length && !isPunct(tokens[index + 1], ',')) break;
      }
      applySearchPath(statement, 'SET', index >= tokens.length && names.length > 0 ? names : null);
      return true;
    }
    if (!isWord(tokens[0], 'SELECT')) return false;
    let index = 1;
    if (isWord(tokens[1], 'PG_CATALOG') && isPunct(tokens[2], '.')) index = 3;
    if (
      !isWord(tokens[index], 'SET_CONFIG') ||
      !isPunct(tokens[index + 1], '(') ||
      plainStringValue(tokens[index + 2])?.toLowerCase() !== 'search_path' ||
      !isPunct(tokens[index + 3], ',')
    ) {
      return false;
    }
    const value = plainStringValue(tokens[index + 4]);
    applySearchPath(
      statement,
      'SELECT SET_CONFIG',
      value !== null && isPunct(tokens[index + 5], ',') ? splitSearchPathList(value) : null,
    );
    return true;
  };

  for (const { statements: fileStatements } of split) {
    searchSchema = 'public';
    for (const statement of fileStatements) {
      const tokens = tokenizeStatement(statement.text, statement.line);
      const first = tokenAt(tokens, 0);
      const second = tokenAt(tokens, 1);
      if (!first || first.kind !== 'word') {
        record(statement, 'STATEMENT', 'warning', 'Statement could not be read.');
        continue;
      }
      const firstWord = first.value.toUpperCase();
      const secondWord = second?.kind === 'word' ? second.value.toUpperCase() : '';

      const createWords = tokens
        .slice(1, 6)
        .map((token) => (token.kind === 'word' ? token.value.toUpperCase() : ''));
      let viewIndex = -1;
      let materializedView = false;
      if (firstWord === 'CREATE') {
        let position = 0;
        if (createWords[0] === 'OR' && createWords[1] === 'REPLACE') position = 2;
        while (['TEMP', 'TEMPORARY', 'RECURSIVE'].includes(createWords[position] ?? '')) position += 1;
        if (createWords[position] === 'VIEW') viewIndex = position + 2;
        if (createWords[position] === 'MATERIALIZED' && createWords[position + 1] === 'VIEW') {
          viewIndex = position + 3;
          materializedView = true;
        }
      }

      if (viewIndex !== -1) {
        parseCreateView(statement, tokens, viewIndex, materializedView);
      } else if (firstWord === 'ALTER' && secondWord === 'VIEW') {
        parseAlterView(statement, tokens);
      } else if (firstWord === 'DROP' && (secondWord === 'VIEW' || secondWord === 'MATERIALIZED')) {
        let cursor = secondWord === 'VIEW' ? 2 : 3;
        if (isWord(tokens[cursor], 'IF') && isWord(tokens[cursor + 1], 'EXISTS')) cursor += 2;
        while (cursor < tokens.length) {
          const name = readQualifiedName(tokens, cursor, searchSchema);
          if (!name) break;
          views.delete(tableKey(name.schema, name.name));
          if (!isPunct(tokens[name.next], ',')) break;
          cursor = name.next + 1;
        }
        record(statement, 'DROP VIEW', 'parsed', 'View dropped.');
      } else if (
        NOT_RLS_RELEVANT.some((words) =>
          words.length === 1 ? firstWord === words[0] : firstWord === words[0] && secondWord === words[1],
        )
      ) {
        record(
          statement,
          firstWord === 'GRANT' || firstWord === 'REVOKE' || firstWord === 'COMMENT'
            ? firstWord
            : [firstWord, secondWord].filter(Boolean).join(' '),
          'parsed',
          'Not a row level security statement (skipped).',
        );
      } else if (firstWord === 'CREATE' && secondWord === 'TABLE') {
        parseCreateTable(statement, tokens);
      } else if (firstWord === 'CREATE' && secondWord === 'POLICY') {
        parseCreatePolicy(statement, tokens);
      } else if (firstWord === 'ALTER' && secondWord === 'TABLE') {
        parseAlterTable(statement, tokens);
      } else if (firstWord === 'ALTER' && secondWord === 'POLICY') {
        parseAlterPolicy(statement, tokens);
      } else if (firstWord === 'DROP' && secondWord === 'POLICY') {
        parseDropPolicy(statement, tokens);
      } else if (firstWord === 'DROP' && secondWord === 'TABLE') {
        parseDropTable(statement, tokens);
      } else if (firstWord === 'DO') {
        parseDoBlock(statement);
      } else if (['SET', 'RESET', 'SELECT'].includes(firstWord) && parseSearchPath(statement, tokens)) {
        // search_path handled.
      } else if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(firstWord)) {
        record(statement, firstWord, 'parsed', 'Transaction control (not analysed).');
      } else {
        const label =
          firstWord === 'CREATE' && createWords[0] === 'OR' && createWords[1] === 'REPLACE'
            ? ['CREATE OR REPLACE', createWords[2]].filter(Boolean).join(' ')
            : [firstWord, secondWord].filter(Boolean).join(' ');
        record(
          statement,
          label,
          'unsupported',
          'Not a supported table/RLS/policy statement; no state was inferred.',
        );
      }
    }
  }

  for (const { words, statement } of doBlocks) {
    for (const table of tables.values()) {
      if (!words.has(table.name.toLowerCase())) continue;
      table.columnsComplete = false;
      warnings.push(
        `${statement.file}:${statement.line}: DO block references ${table.displayName} next to DDL keywords; its columns, RLS state and policies are not modelled — needs review.`,
      );
    }
  }

  const inventoryTables: ImportedTable[] = Array.from(tables.values())
    .map((table) => ({
      schema: table.schema,
      name: table.name,
      displayName: table.displayName,
      columns: table.columns,
      columnsComplete: table.columnsComplete,
      primaryKey: table.primaryKey,
      foreignKeys: table.foreignKeys,
      rls: table.rls,
      rlsLocations: table.rlsLocations,
      forced: table.forced,
      definedInFiles: table.definedInFiles,
      policies: Array.from(table.policies.values()),
      locations: table.locations,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  const inventory: ImportedInventory = {
    version: 2,
    importedAt: new Date().toISOString(),
    files: split.map(({ file, statements: fileStatements }) => ({
      name: file.name,
      size: file.size,
      statements: fileStatements.length,
    })),
    tables: inventoryTables,
    views: Array.from(views.values()).sort((a, b) => a.displayName.localeCompare(b.displayName)),
    policyEvents,
    statements,
    warnings,
    stats: {
      totalStatements,
      parsed: statements.filter((statement) => statement.status === 'parsed').length,
      needsReview: statements.filter((statement) => statement.status !== 'parsed').length,
      tables: inventoryTables.length,
      policies: inventoryTables.reduce((total, table) => total + table.policies.length, 0),
      incompleteTables: inventoryTables.filter((table) => !table.definedInFiles).length,
    },
  };

  return { inventory, errors: [] };
}

export function suggestChecks(table: ImportedTable): PolicySuggestion[] {
  const operations = ['SELECT', 'INSERT', 'UPDATE', 'DELETE'] as const;
  return operations.map((operation) => {
    const matching = table.policies.filter(
      (policy) => policy.command === operation || policy.command === 'ALL',
    );
    const covered = matching.length > 0;
    let hint: string;
    if (covered) {
      hint =
        policyCountLabel(matching.length) +
        (operation === 'UPDATE'
          ? ' includes UPDATE or ALL, but read visibility and row checks still need review.'
          : ` includes ${operation} or ALL.`);
    } else {
      hint = `No ${operation} or ALL policy was found in the supplied files.`;
    }
    const caveat =
      operation === 'UPDATE'
        ? 'UPDATE also depends on SELECT visibility for rows the statement must read; confirm USING and WITH CHECK separately. A missing policy here is not proof of a vulnerability.'
        : undefined;
    if (operation === 'UPDATE' && !covered) {
      hint = 'No UPDATE or ALL policy was found. An UPDATE policy alone is not sufficient without matching SELECT visibility.';
    }
    return {
      operation,
      covered,
      policyCount: matching.length,
      hint,
      ...(caveat ? { caveat } : {}),
    };
  });
}

function policyCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'policy' : 'policies'}`;
}

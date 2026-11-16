import { splitSqlStatements, tokenizeStatement, type SqlStatement, type SqlToken } from './sql/tokenize';
import type {
  ImportedColumn,
  ImportedInventory,
  ImportedPolicy,
  ImportedPolicyCommand,
  ImportedPolicyEvent,
  ImportedPolicyMode,
  ImportedRlsState,
  ImportedStatement,
  ImportedStatementStatus,
  ImportedTable,
  MigrationFileInput,
  ParseMigrationResult,
  PolicySuggestion,
  SourceLocation,
} from './types';

export const SQL_IMPORT_LIMITS = {
  maxFiles: 20,
  maxFileBytes: 512 * 1024,
  maxTotalBytes: 2 * 1024 * 1024,
  maxStatements: 2000,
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

function readQualifiedName(tokens: SqlToken[], index: number): QualifiedName | null {
  const first = tokens[index];
  if (!first || (first.kind !== 'word' && first.kind !== 'identifier')) return null;
  let schema = 'public';
  let nameToken = first;
  let next = index + 1;
  if (isPunct(tokens[next], '.')) {
    const second = tokens[next + 1];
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
  rls: ImportedRlsState;
  rlsLocations: SourceLocation[];
  definedInFiles: boolean;
  policies: Map<string, ImportedPolicy>;
  locations: SourceLocation[];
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
  const statements: ImportedStatement[] = [];

  const ensureTable = (schema: string, name: string, location: SourceLocation): MutableTable => {
    const key = tableKey(schema, name);
    let table = tables.get(key);
    if (!table) {
      table = {
        schema,
        name,
        displayName: displayNameFor(schema, name),
        columns: [],
        rls: 'not-found',
        rlsLocations: [],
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
    const qualified = readQualifiedName(tokens, index);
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

    const items: SqlToken[][] = [];
    let current: SqlToken[] = [];
    let depth = 0;
    for (let cursor = qualified.next + 1; cursor < close; cursor += 1) {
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

    const columns: ImportedColumn[] = [];
    let columnWarning = false;
    for (const item of items) {
      const head = item[0];
      if (!head) continue;
      if (head.kind === 'word' && ['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN', 'EXCLUDE', 'LIKE'].includes(head.value.toUpperCase())) {
        continue;
      }
      if (head.kind !== 'word' && head.kind !== 'identifier') {
        columnWarning = true;
        continue;
      }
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
      if (typeEnd <= 1) {
        columnWarning = true;
        continue;
      }
      const typeRaw = statement.text.slice(item[1].start, item[typeEnd - 1].end);
      columns.push({ name: normalizeName(head), type: typeRaw.replace(/\s+/g, ' ').trim() });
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
      return;
    }
    table.definedInFiles = true;
    table.columns = columns;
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
    const qualified = readQualifiedName(tokens, index);
    if (!qualified) {
      record(statement, 'ALTER TABLE', 'warning', 'Could not read the table name.');
      return;
    }
    const rest = tokens.slice(qualified.next);
    const enableIndex = rest.findIndex(
      (token, offset) =>
        (isWord(token, 'ENABLE') || isWord(token, 'DISABLE')) &&
        isWord(rest[offset + 1], 'ROW') &&
        isWord(rest[offset + 2], 'LEVEL') &&
        isWord(rest[offset + 3], 'SECURITY'),
    );
    if (enableIndex === -1) {
      record(
        statement,
        'ALTER TABLE',
        'unsupported',
        `ALTER TABLE ${qualified.name} is not an ENABLE/DISABLE ROW LEVEL SECURITY statement.`,
      );
      return;
    }
    const state: ImportedRlsState = isWord(rest[enableIndex], 'ENABLE') ? 'enabled' : 'disabled';
    const location = locationOf(statement);
    const table = ensureTable(qualified.schema, qualified.name, location);
    table.rls = state;
    table.rlsLocations.push(location);
    record(
      statement,
      'ALTER TABLE',
      'parsed',
      `ROW LEVEL SECURITY ${state.toUpperCase()} on ${table.displayName}.`,
    );
  };

  const parseCreatePolicy = (statement: SqlStatement, tokens: SqlToken[]) => {
    let index = 2;
    if (isWord(tokens[index], 'IF') && isWord(tokens[index + 1], 'NOT') && isWord(tokens[index + 2], 'EXISTS')) {
      index += 3;
    }
    const nameToken = tokens[index];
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
    const qualified = readQualifiedName(tokens, index);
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
        const next = tokens[index + 1];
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
        const next = tokens[index + 1];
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
    const nameToken = tokens[index];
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
    const qualified = readQualifiedName(tokens, index);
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
          const next = tokens[index + 2];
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
    const nameToken = tokens[index];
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
    const qualified = readQualifiedName(tokens, index);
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

  for (const { statements: fileStatements } of split) {
    for (const statement of fileStatements) {
      const tokens = tokenizeStatement(statement.text, statement.line);
      const first = tokens[0];
      const second = tokens[1];
      if (!first || first.kind !== 'word') {
        record(statement, 'STATEMENT', 'warning', 'Statement could not be read.');
        continue;
      }
      const firstWord = first.value.toUpperCase();
      const secondWord = second?.kind === 'word' ? second.value.toUpperCase() : '';

      if (firstWord === 'CREATE' && secondWord === 'TABLE') {
        parseCreateTable(statement, tokens);
      } else if (firstWord === 'CREATE' && secondWord === 'POLICY') {
        parseCreatePolicy(statement, tokens);
      } else if (firstWord === 'ALTER' && secondWord === 'TABLE') {
        parseAlterTable(statement, tokens);
      } else if (firstWord === 'ALTER' && secondWord === 'POLICY') {
        parseAlterPolicy(statement, tokens);
      } else if (firstWord === 'DROP' && secondWord === 'POLICY') {
        parseDropPolicy(statement, tokens);
      } else if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(firstWord)) {
        record(statement, firstWord, 'parsed', 'Transaction control (not analysed).');
      } else {
        record(
          statement,
          [firstWord, secondWord].filter(Boolean).join(' '),
          'unsupported',
          'Not a supported table/RLS/policy statement; no state was inferred.',
        );
      }
    }
  }

  const inventoryTables: ImportedTable[] = Array.from(tables.values())
    .map((table) => ({
      schema: table.schema,
      name: table.name,
      displayName: table.displayName,
      columns: table.columns,
      rls: table.rls,
      rlsLocations: table.rlsLocations,
      definedInFiles: table.definedInFiles,
      policies: Array.from(table.policies.values()),
      locations: table.locations,
    }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName));

  const inventory: ImportedInventory = {
    version: 1,
    importedAt: new Date().toISOString(),
    files: split.map(({ file, statements: fileStatements }) => ({
      name: file.name,
      size: file.size,
      statements: fileStatements.length,
    })),
    tables: inventoryTables,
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

// scripts/rlspect-action.mts
import { appendFileSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

// src/lib/staticFindings.ts
var FINDING_SEVERITY_ORDER = ["high", "medium", "low"];
var FINDING_SEVERITY_LABELS = {
  high: "High",
  medium: "Medium",
  low: "Low"
};
var FINDING_RULE_CODES = {
  "rls-off": "RLS-001",
  "open-write": "RLS-002",
  "open-insert": "RLS-003",
  "user-metadata": "RLS-004",
  "open-read": "RLS-005",
  "no-policies": "RLS-006",
  "public-role-write": "RLS-007",
  "view-bypass": "RLS-008"
};
var WRITE_COMMANDS = /* @__PURE__ */ new Set(["INSERT", "UPDATE", "DELETE", "ALL"]);
function quoteIdent(name) {
  return `"${name.replace(/"/g, '""')}"`;
}
function qualified(table) {
  return `${quoteIdent(table.schema)}.${quoteIdent(table.name)}`;
}
function peel(expression) {
  let value = expression.trim().toLowerCase();
  while (value.startsWith("(") && value.endsWith(")")) {
    value = value.slice(1, -1).trim();
  }
  return value;
}
var ALWAYS_TRUE = /* @__PURE__ */ new Set(["true", "1 = 1", "1=1", "'true'::boolean", "true::boolean", "'t'::boolean"]);
function isAlwaysTrue(expression) {
  if (expression === null) return false;
  return ALWAYS_TRUE.has(peel(expression));
}
var SIGNED_IN_ONLY = /* @__PURE__ */ new Set([
  "auth.uid() is not null",
  "(select auth.uid()) is not null",
  "auth.role() = 'authenticated'",
  "(select auth.role()) = 'authenticated'",
  "auth.jwt() ->> 'role' = 'authenticated'"
]);
function isSignedInOnly(expression) {
  if (expression === null) return false;
  return SIGNED_IN_ONLY.has(peel(expression));
}
function isOpen(expression) {
  return isAlwaysTrue(expression) || isSignedInOnly(expression);
}
function readsUserMetadata(expression) {
  if (expression === null) return false;
  const lower = expression.toLowerCase();
  return lower.includes("user_metadata") || lower.includes("raw_user_meta_data");
}
function includesAnonymous(roles) {
  return roles.some((role) => role === "PUBLIC" || role.toLowerCase() === "anon");
}
function userColumns(table) {
  return table.foreignKeys.filter((key) => key.referencedSchema === "auth" && key.referencedTable === "users").flatMap((key) => key.columns);
}
function rolesLabel(roles) {
  return roles.includes("PUBLIC") ? "everyone (no TO clause, so PUBLIC)" : roles.join(", ");
}
var PRIVILEGED_ROLES = /* @__PURE__ */ new Set(["service_role", "postgres", "supabase_admin"]);
function onlyPrivileged(roles) {
  return roles.length > 0 && roles.every((role) => PRIVILEGED_ROLES.has(role.toLowerCase()));
}
function rolesCovered(restrictive, permissive) {
  if (restrictive.includes("PUBLIC")) return true;
  return !permissive.includes("PUBLIC") && permissive.every((role) => restrictive.includes(role));
}
function narrowedByRestrictive(table, policy) {
  return table.policies.some(
    (other) => other.mode === "RESTRICTIVE" && (other.command === policy.command || other.command === "ALL") && rolesCovered(other.roles, policy.roles) && (other.using !== null || other.withCheck !== null) && !isOpen(other.using) && !isOpen(other.withCheck)
  );
}
function whoLabel(policy, expression) {
  return isSignedInOnly(expression) ? "any signed-in user" : rolesLabel(policy.roles);
}
function policyFindings(table, policy) {
  const findings = [];
  const base = {
    table: table.displayName,
    policy: policy.name,
    location: policy.location,
    suggestionSql: null
  };
  if (onlyPrivileged(policy.roles)) return findings;
  const permissive = policy.mode === "PERMISSIVE" && !narrowedByRestrictive(table, policy);
  const write = WRITE_COMMANDS.has(policy.command);
  let flaggedWrite = false;
  if (readsUserMetadata(policy.using) || readsUserMetadata(policy.withCheck)) {
    findings.push({
      ...base,
      rule: "user-metadata",
      severity: "high",
      title: `Policy "${policy.name}" trusts user_metadata`,
      risk: "Signed-in users can change their own user_metadata through the Supabase client, so a check such as role = admin can be met by anyone who edits their profile.",
      fix: "Decide access from data users cannot edit: app_metadata set by a trusted server, or a roles table that is itself protected by RLS."
    });
    flaggedWrite = write;
  }
  if (permissive && write && policy.command !== "INSERT" && !flaggedWrite) {
    const openUsing = isOpen(policy.using);
    const openCheck = policy.command !== "DELETE" && isOpen(policy.withCheck);
    if (openUsing) {
      const verb = policy.command === "ALL" ? "read, add, change and delete" : policy.command === "DELETE" ? "delete" : "change";
      const signedIn = isSignedInOnly(policy.using);
      findings.push({
        ...base,
        rule: "open-write",
        severity: "high",
        title: signedIn ? `${policy.command} policy "${policy.name}" only checks that someone is signed in` : `${policy.command} policy "${policy.name}" allows every row`,
        risk: `Its USING clause ${signedIn ? `(${policy.using}) is true for every signed-in user` : "is always true"}, so ${whoLabel(policy, policy.using)} can ${verb} other people's rows in ${table.displayName}, as far as table grants allow.`,
        fix: "Limit the policy to the row's owner, for example USING (owner_column = (select auth.uid())) with a matching WITH CHECK."
      });
      flaggedWrite = true;
    } else if (openCheck) {
      findings.push({
        ...base,
        rule: "open-write",
        severity: "medium",
        title: `${policy.command} policy "${policy.name}" does not check the new row`,
        risk: `USING limits which rows can be changed, but WITH CHECK ${isSignedInOnly(policy.withCheck) ? "only checks that someone is signed in" : "is always true"}. A user can rewrite their own row with any values, including handing it to another user by changing its owner column.`,
        fix: "Repeat the owner condition in WITH CHECK, or leave WITH CHECK out so PostgreSQL reuses the USING condition."
      });
      flaggedWrite = true;
    }
  }
  if (permissive && (policy.command === "INSERT" || policy.command === "ALL") && isOpen(policy.withCheck) && !flaggedWrite) {
    const ownerColumns = userColumns(table);
    const storageObjects = table.schema === "storage" && table.name === "objects";
    const who = whoLabel(policy, policy.withCheck);
    const lead = isSignedInOnly(policy.withCheck) ? `Its WITH CHECK only asks whether someone is signed in, so ${who} can` : `WITH CHECK (true) lets ${who}`;
    findings.push({
      ...base,
      rule: "open-insert",
      severity: ownerColumns.length > 0 || storageObjects ? "high" : "medium",
      title: `INSERT policy "${policy.name}" accepts any row`,
      risk: storageObjects ? `This lets ${who} upload files to any bucket and any path in Supabase Storage.` : ownerColumns.length > 0 ? `${lead} insert rows with any values, so a row can claim to belong to another user through ${ownerColumns.join(", ")}.` : `${lead} insert rows with any values. That can be intended for something like a public form.`,
      fix: storageObjects ? "Limit uploads to one bucket and the user's own folder, for example WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = (select auth.uid())::text)." : ownerColumns.length > 0 ? `Check the owner column on insert: WITH CHECK (${ownerColumns[0]} = (select auth.uid())).` : "Keep the inserted columns minimal and add rate limiting outside the database if the table takes anonymous input."
    });
    flaggedWrite = true;
  }
  if (permissive && policy.command === "SELECT" && isAlwaysTrue(policy.using) && includesAnonymous(policy.roles)) {
    findings.push({
      ...base,
      rule: "open-read",
      severity: "low",
      title: `Every row of ${table.displayName} is readable without signing in`,
      risk: "Anonymous visitors can read every row and every column. That is fine for public data such as published posts, and a leak for anything private.",
      fix: "Confirm the data is meant to be public. If some columns are private, move them to another table or expose a view with only the public columns."
    });
  }
  if (policy.mode === "PERMISSIVE" && write && !flaggedWrite && policy.roles.includes("PUBLIC")) {
    findings.push({
      ...base,
      rule: "public-role-write",
      severity: "low",
      title: `Write policy "${policy.name}" has no TO clause`,
      risk: "Without TO, the policy applies to every role, including anon. The condition may still block anonymous users, but the intent is not stated and the policy is evaluated for every request.",
      fix: "State the role the policy is for, usually authenticated.",
      suggestionSql: `ALTER POLICY ${quoteIdent(policy.name)} ON ${qualified(table)} TO authenticated;`
    });
  }
  return findings;
}
function tableFindings(table) {
  const findings = [];
  const explicitlyDisabled = table.rls === "disabled";
  if (!table.definedInFiles && !explicitlyDisabled) return findings;
  if (table.rls !== "enabled") {
    const exposed = table.schema === "public";
    const policyNote = table.policies.length > 0 ? ` Its ${table.policies.length === 1 ? "policy has" : `${table.policies.length} policies have`} no effect until RLS is on.` : "";
    const elsewhere = table.definedInFiles ? "" : " The table itself is defined outside these files.";
    findings.push({
      rule: "rls-off",
      severity: exposed && table.definedInFiles ? "high" : "medium",
      table: table.displayName,
      policy: null,
      location: table.rlsLocations.at(-1) ?? table.locations.at(0) ?? null,
      title: `Row level security is ${explicitlyDisabled ? "disabled" : "never enabled"} on ${table.displayName}`,
      risk: (exposed ? "Tables in the public schema are reachable through Supabase's API. Without RLS, anyone holding the project's public anon key can read and change every row, as far as table grants allow." : `Without RLS, any role with grants on ${table.displayName} reaches every row. This matters if the ${table.schema} schema is exposed through the API.`) + policyNote + elsewhere,
      fix: "Enable row level security, then add policies for each operation the app needs.",
      suggestionSql: `ALTER TABLE ${qualified(table)} ENABLE ROW LEVEL SECURITY;`
    });
  } else if (table.policies.length === 0) {
    findings.push({
      rule: "no-policies",
      severity: "low",
      table: table.displayName,
      policy: null,
      location: table.rlsLocations.at(-1) ?? null,
      title: `${table.displayName} has RLS on but no policies`,
      risk: "With no policies, anon and authenticated users are denied everything. That is a safe default, but if the app expects to read this table, it will silently get no rows.",
      fix: "If only server code (service role) uses this table, document that. Otherwise add the policies the app needs.",
      suggestionSql: null
    });
  } else if (table.policies.every((policy) => policy.mode === "RESTRICTIVE")) {
    findings.push({
      rule: "no-policies",
      severity: "low",
      table: table.displayName,
      policy: null,
      location: table.rlsLocations.at(-1) ?? null,
      title: `${table.displayName} has only restrictive policies`,
      risk: "Restrictive policies only narrow access that a permissive policy grants. With no permissive policy, every request is denied.",
      fix: "Add a permissive policy for each operation the app needs, and keep the restrictive ones as extra conditions.",
      suggestionSql: null
    });
  }
  return findings;
}
function viewFindings(view, inventory) {
  if (view.schema !== "public" || view.securityInvoker) return [];
  const protectedSources = view.sources.filter(
    (source) => inventory.tables.some((table) => `${table.schema}.${table.name}` === source && table.rls === "enabled")
  );
  const kind = view.materialized ? "Materialized view" : "View";
  return [
    {
      rule: "view-bypass",
      severity: protectedSources.length > 0 ? "high" : "medium",
      table: view.displayName,
      policy: null,
      location: view.location,
      title: `${kind} ${view.displayName} skips row level security`,
      risk: (view.materialized ? "A materialized view stores a copy of the rows and never applies the RLS of the tables it reads." : "A view runs with its owner's rights unless it sets security_invoker, so the RLS of the tables it reads does not apply to the caller.") + (protectedSources.length > 0 ? ` It reads ${protectedSources.join(", ")}, which ${protectedSources.length === 1 ? "has" : "have"} RLS on, so the API can return rows those policies would hide.` : " Views in the public schema are reachable through the API."),
      fix: view.materialized ? "Move the materialized view to a schema the API does not expose, or revoke SELECT on it from anon and authenticated." : "Create the view WITH (security_invoker = true) on PostgreSQL 15 or later, or move it out of the public schema.",
      suggestionSql: view.materialized ? `REVOKE SELECT ON ${qualified(view)} FROM anon, authenticated;` : `ALTER VIEW ${qualified(view)} SET (security_invoker = true);`
    }
  ];
}
function compareText(a, b) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}
function severityRank(severity) {
  return FINDING_SEVERITY_ORDER.indexOf(severity);
}
function findStaticRisks(inventory) {
  const raw = [];
  for (const table of inventory.tables) {
    raw.push(...tableFindings(table));
    for (const policy of table.policies) raw.push(...policyFindings(table, policy));
  }
  for (const view of inventory.views ?? []) raw.push(...viewFindings(view, inventory));
  raw.sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || compareText(a.table, b.table) || compareText(FINDING_RULE_CODES[a.rule], FINDING_RULE_CODES[b.rule]) || compareText(a.policy ?? "", b.policy ?? "")
  );
  return raw.map((finding, index) => ({ ...finding, id: `F-${String(index + 1).padStart(2, "0")}` }));
}
function countBySeverity(findings) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const finding of findings) counts[finding.severity] += 1;
  return counts;
}

// src/lib/sql/tokenize.ts
function countNewlines(text) {
  let count = 0;
  for (const char of text) if (char === "\n") count += 1;
  return count;
}
var DOLLAR_DELIMITER_RE = /\$([A-Za-z_][A-Za-z0-9_]*)?\$/y;
var IDENTIFIER_CHAR_RE = /[A-Za-z0-9_$\u0080-\uffff]/;
var IDENTIFIER_START_RE = /[A-Za-z_\u0080-\uffff]/;
function dollarDelimiterAt(text, index) {
  if (index > 0 && IDENTIFIER_CHAR_RE.test(text[index - 1])) return null;
  DOLLAR_DELIMITER_RE.lastIndex = index;
  const match = DOLLAR_DELIMITER_RE.exec(text);
  return match ? match[0] : null;
}
function isRoutineHeader(words) {
  const [a, b, c, d] = words;
  if (a !== "create") return false;
  if (b === "function" || b === "procedure") return true;
  return b === "or" && c === "replace" && (d === "function" || d === "procedure");
}
function escapePrefixedString(text, quoteIndex) {
  const previous = text[quoteIndex - 1];
  if (previous !== "E" && previous !== "e") return false;
  const before = quoteIndex >= 2 ? text[quoteIndex - 2] : void 0;
  return before === void 0 || !/[A-Za-z0-9_$]/.test(before);
}
function splitSqlStatements(file, source) {
  const text = source.charCodeAt(0) === 65279 ? source.slice(1) : source;
  const statements = [];
  const warnings = [];
  let buffer = "";
  let active = false;
  let statementLine = 1;
  let line = 1;
  let index = 0;
  let headerWords = [];
  let parenDepth = 0;
  let beginDepth = 0;
  const finish2 = () => {
    const trimmed = buffer.trimEnd();
    if (trimmed.length > 0) {
      statements.push({
        file,
        index: statements.length + 1,
        line: statementLine,
        text: trimmed
      });
    }
    buffer = "";
    active = false;
    headerWords = [];
    parenDepth = 0;
    beginDepth = 0;
  };
  while (index < text.length) {
    const char = text[index];
    if (char === "\r") {
      index += 1;
      continue;
    }
    if (char === "\n") {
      line += 1;
      if (active) buffer += "\n";
      index += 1;
      continue;
    }
    if (char === "-" && text[index + 1] === "-") {
      while (index < text.length && text[index] !== "\n") index += 1;
      if (active) buffer += " ";
      continue;
    }
    if (!active && char === "\\") {
      const commandLine = line;
      let end = index;
      while (end < text.length && text[end] !== "\n") end += 1;
      const command = text.slice(index, Math.min(end, index + 40)).trim();
      warnings.push(`${file}:${commandLine}: psql meta-command ${command} was skipped`);
      index = end;
      continue;
    }
    if (char === "/" && text[index + 1] === "*") {
      const startLine = line;
      index += 2;
      let depth = 1;
      while (index < text.length && depth > 0) {
        if (text[index] === "/" && text[index + 1] === "*") {
          depth += 1;
          index += 2;
        } else if (text[index] === "*" && text[index + 1] === "/") {
          depth -= 1;
          index += 2;
        } else {
          if (text[index] === "\n") line += 1;
          index += 1;
        }
      }
      if (depth > 0) {
        warnings.push(`${file}:${startLine}: unterminated block comment`);
      }
      if (active) buffer += " ";
      continue;
    }
    if (!active && /\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === ";" && beginDepth === 0) {
      finish2();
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
        if (text[index] === "\n") line += 1;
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
        if (backslashEscapes && text[index] === "\\") {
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
        if (text[index] === "\n") line += 1;
        index += 1;
      }
      if (!closed) warnings.push(`${file}:${line}: unterminated string literal`);
      buffer += text.slice(start, index);
      continue;
    }
    if (char === "$") {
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
        if (lower === "begin") beginDepth += 1;
        else if (lower === "case" && beginDepth > 0) beginDepth += 1;
        else if (lower === "end" && beginDepth > 0) beginDepth -= 1;
      }
      continue;
    }
    if (char === "(") parenDepth += 1;
    if (char === ")" && parenDepth > 0) parenDepth -= 1;
    buffer += char;
    index += 1;
  }
  finish2();
  return { statements, warnings };
}
function tokenizeStatement(source, baseLine = 1) {
  const tokens = [];
  let index = 0;
  let line = baseLine;
  const push = (kind, start, end, tokenLine, quoted) => {
    tokens.push({
      kind,
      value: source.slice(start, end),
      start,
      end,
      line: tokenLine,
      ...quoted ? { quoted: true } : {}
    });
  };
  while (index < source.length) {
    const char = source[index];
    if (char === "\n") {
      line += 1;
      index += 1;
      continue;
    }
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === "-" && source[index + 1] === "-") {
      while (index < source.length && source[index] !== "\n") index += 1;
      continue;
    }
    if (char === "/" && source[index + 1] === "*") {
      index += 2;
      let depth = 1;
      while (index < source.length && depth > 0) {
        if (source[index] === "/" && source[index + 1] === "*") {
          depth += 1;
          index += 2;
        } else if (source[index] === "*" && source[index + 1] === "/") {
          depth -= 1;
          index += 2;
        } else {
          if (source[index] === "\n") line += 1;
          index += 1;
        }
      }
      continue;
    }
    if (char === '"') {
      const start = index;
      const tokenLine = line;
      index += 1;
      let value = "";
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
        if (source[index] === "\n") line += 1;
        value += source[index];
        index += 1;
      }
      tokens.push({ kind: "identifier", value, start, end: index, line: tokenLine, quoted: true });
      continue;
    }
    if (char === "'") {
      const start = index;
      const tokenLine = line;
      const backslashEscapes = escapePrefixedString(source, index);
      index += 1;
      while (index < source.length) {
        if (backslashEscapes && source[index] === "\\") {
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
        if (source[index] === "\n") line += 1;
        index += 1;
      }
      push("string", start, index, tokenLine);
      continue;
    }
    if (char === "$") {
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
        push("string", start, index, tokenLine);
        continue;
      }
      if (/[0-9]/.test(source[index + 1] ?? "")) {
        const start = index;
        index += 2;
        while (index < source.length && /[0-9]/.test(source[index])) index += 1;
        push("word", start, index, line);
        continue;
      }
    }
    if (/[0-9]/.test(char)) {
      const start = index;
      while (index < source.length && /[0-9]/.test(source[index])) index += 1;
      if (source[index] === "." && /[0-9]/.test(source[index + 1] ?? "")) {
        index += 1;
        while (index < source.length && /[0-9]/.test(source[index])) index += 1;
      }
      push("number", start, index, line);
      continue;
    }
    if (/[A-Za-z_\u0080-\uffff]/.test(char)) {
      const start = index;
      while (index < source.length && /[A-Za-z0-9_$\u0080-\uffff]/.test(source[index])) index += 1;
      push("word", start, index, line);
      continue;
    }
    push("punct", index, index + 1, line);
    index += 1;
  }
  return tokens;
}

// src/lib/sqlImport.ts
var SQL_IMPORT_LIMITS = {
  maxFiles: 20,
  maxFileBytes: 512 * 1024,
  maxTotalBytes: 2 * 1024 * 1024,
  maxStatements: 5e3,
  maxExpressionChars: 2e3
};
var POLICY_COMMANDS = ["ALL", "SELECT", "INSERT", "UPDATE", "DELETE"];
var POLICY_MODES = ["PERMISSIVE", "RESTRICTIVE"];
var COLUMN_CONSTRAINTS = /* @__PURE__ */ new Set([
  "PRIMARY",
  "NOT",
  "NULL",
  "DEFAULT",
  "UNIQUE",
  "CHECK",
  "REFERENCES",
  "CONSTRAINT",
  "GENERATED",
  "COLLATE",
  "IDENTITY"
]);
var POLICY_CLAUSES = /* @__PURE__ */ new Set(["AS", "FOR", "TO", "USING", "WITH"]);
function tokenAt(tokens, index) {
  return index >= 0 && index < tokens.length ? tokens[index] : void 0;
}
function isWord(token, word) {
  return token?.kind === "word" && token.value.toUpperCase() === word;
}
function isPunct(token, value) {
  return token?.kind === "punct" && token.value === value;
}
function normalizeName(token) {
  return token.quoted ? token.value : token.value.toLowerCase();
}
function normalizeExpression(raw) {
  const collapsed = raw.replace(/\s+/g, " ").trim();
  if (collapsed.length <= SQL_IMPORT_LIMITS.maxExpressionChars) {
    return { value: collapsed, truncated: false };
  }
  return {
    value: `${collapsed.slice(0, SQL_IMPORT_LIMITS.maxExpressionChars)}\u2026`,
    truncated: true
  };
}
function normalizeRole(token) {
  const name = normalizeName(token);
  return name.toUpperCase() === "PUBLIC" ? "PUBLIC" : name;
}
function locationOf(statement) {
  return { file: statement.file, line: statement.line, statement: statement.index };
}
function readQualifiedName(tokens, index, defaultSchema = "public") {
  const first = tokenAt(tokens, index);
  if (!first || first.kind !== "word" && first.kind !== "identifier") return null;
  let schema = defaultSchema;
  let nameToken = first;
  let next = index + 1;
  if (isPunct(tokens[next], ".")) {
    const second = tokenAt(tokens, next + 1);
    if (!second || second.kind !== "word" && second.kind !== "identifier") return null;
    schema = normalizeName(first);
    nameToken = second;
    next += 2;
  }
  return { schema, name: normalizeName(nameToken), next };
}
function findClosingParen(tokens, openIndex) {
  let depth = 0;
  for (let index = openIndex; index < tokens.length; index += 1) {
    if (isPunct(tokens[index], "(")) depth += 1;
    if (isPunct(tokens[index], ")")) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}
function readParenthesized(source, tokens, index) {
  if (!isPunct(tokens[index], "(")) return null;
  const close = findClosingParen(tokens, index);
  if (close === -1) return null;
  const raw = source.slice(tokens[index].end, tokens[close].start);
  const normalized = normalizeExpression(raw);
  return { ...normalized, next: close + 1 };
}
var SERIAL_TYPES = /* @__PURE__ */ new Set(["smallserial", "serial", "bigserial", "serial2", "serial4", "serial8"]);
function readIdentifierList(tokens, openIndex) {
  if (!isPunct(tokens[openIndex], "(")) return null;
  const close = findClosingParen(tokens, openIndex);
  if (close === -1) return null;
  const names = [];
  for (let index = openIndex + 1; index < close; index += 1) {
    const token = tokens[index];
    if (token.kind === "word" || token.kind === "identifier") names.push(normalizeName(token));
  }
  return names.length > 0 ? { names, next: close + 1 } : null;
}
function readForeignKey(tokens, columnIndex, columns) {
  if (!isWord(tokens[columnIndex], "REFERENCES")) return null;
  const qualified2 = readQualifiedName(tokens, columnIndex + 1);
  if (!qualified2) return null;
  const referenced = readIdentifierList(tokens, qualified2.next);
  if (!referenced) {
    const isAuthUsers = qualified2.schema === "auth" && qualified2.name === "users";
    return {
      foreignKey: {
        columns,
        referencedSchema: qualified2.schema,
        referencedTable: qualified2.name,
        referencedColumns: isAuthUsers ? ["id"] : []
      },
      next: qualified2.next
    };
  }
  return {
    foreignKey: {
      columns,
      referencedSchema: qualified2.schema,
      referencedTable: qualified2.name,
      referencedColumns: referenced.names
    },
    next: referenced.next
  };
}
function readTableConstraint(item) {
  let index = 0;
  if (isWord(item[index], "CONSTRAINT")) index += 2;
  if (isWord(item[index], "PRIMARY") && isWord(item[index + 1], "KEY")) {
    const list = readIdentifierList(item, index + 2);
    return list ? { primaryKey: list.names } : null;
  }
  if (isWord(item[index], "FOREIGN") && isWord(item[index + 1], "KEY")) {
    const columns = readIdentifierList(item, index + 2);
    if (!columns) return null;
    const foreign = readForeignKey(item, columns.next, columns.names);
    return foreign ? { foreignKey: foreign.foreignKey } : null;
  }
  return null;
}
function parseColumnDefinition(item, source) {
  const head = tokenAt(item, 0);
  if (!head || head.kind !== "word" && head.kind !== "identifier") return null;
  let typeEnd = 1;
  let innerDepth = 0;
  while (typeEnd < item.length) {
    const token = item[typeEnd];
    if (isPunct(token, "(")) innerDepth += 1;
    if (isPunct(token, ")")) innerDepth -= 1;
    if (innerDepth === 0 && token.kind === "word" && COLUMN_CONSTRAINTS.has(token.value.toUpperCase())) {
      break;
    }
    typeEnd += 1;
  }
  if (typeEnd <= 1) return null;
  const type = source.slice(item[1].start, item[typeEnd - 1].end).replace(/\s+/g, " ").trim();
  if (!type) return null;
  let nullable = true;
  let hasDefault = false;
  let generated = false;
  let generatedIdentity = false;
  let inlinePrimaryKey = false;
  let foreignKey;
  for (let index = typeEnd; index < item.length; index += 1) {
    const token = item[index];
    if (isWord(token, "NOT") && isWord(item[index + 1], "NULL")) {
      nullable = false;
      index += 1;
    } else if (isWord(token, "NULL")) {
      nullable = true;
    } else if (isWord(token, "PRIMARY") && isWord(item[index + 1], "KEY")) {
      inlinePrimaryKey = true;
      nullable = false;
    } else if (isWord(token, "DEFAULT")) {
      hasDefault = true;
    } else if (isWord(token, "GENERATED")) {
      generated = true;
      hasDefault = true;
      for (let lookahead = index + 1; lookahead < item.length; lookahead += 1) {
        if (isWord(item[lookahead], "IDENTITY")) {
          generatedIdentity = true;
          nullable = false;
          break;
        }
      }
    } else if (isWord(token, "REFERENCES")) {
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
    ...foreignKey ? { foreignKey } : {}
  };
}
function splitTableItems(tokens, openIndex) {
  const close = findClosingParen(tokens, openIndex);
  if (close === -1) return null;
  const items = [];
  let current = [];
  let depth = 0;
  for (let cursor = openIndex + 1; cursor < close; cursor += 1) {
    if (isPunct(tokens[cursor], "(")) depth += 1;
    if (isPunct(tokens[cursor], ")")) depth -= 1;
    if (depth === 0 && isPunct(tokens[cursor], ",")) {
      if (current.length > 0) items.push(current);
      current = [];
      continue;
    }
    current.push(tokens[cursor]);
  }
  if (current.length > 0) items.push(current);
  return items;
}
function splitTopLevelTokens(tokens) {
  const groups = [];
  let current = [];
  let depth = 0;
  for (const token of tokens) {
    if (isPunct(token, "(")) depth += 1;
    if (isPunct(token, ")")) depth -= 1;
    if (depth === 0 && isPunct(token, ",")) {
      if (current.length > 0) groups.push(current);
      current = [];
      continue;
    }
    current.push(token);
  }
  if (current.length > 0) groups.push(current);
  return groups;
}
function applyPrimaryKey(table, primaryKey) {
  if (table.primaryKey.length > 0 && table.primaryKey.join(",") !== primaryKey.join(",")) return false;
  table.primaryKey = primaryKey;
  for (const column of table.columns) {
    if (primaryKey.includes(column.name)) column.nullable = false;
  }
  return true;
}
function firstSearchSchema(names) {
  return names.find(
    (name) => name !== "" && name !== "$user" && name !== "pg_catalog" && !name.startsWith("pg_temp")
  ) ?? "public";
}
function plainStringValue(token) {
  if (token?.kind !== "string" || !token.value.startsWith("'") || !token.value.endsWith("'")) return null;
  return token.value.slice(1, -1).replace(/''/g, "'");
}
function splitSearchPathList(value) {
  return value.split(",").map((part) => {
    const name = part.trim();
    return name.length >= 2 && name.startsWith('"') && name.endsWith('"') ? name.slice(1, -1).replace(/""/g, '"') : name.toLowerCase();
  });
}
function displayNameFor(schema, name) {
  return schema === "public" ? name : `${schema}.${name}`;
}
function tableKey(schema, name) {
  return `${schema}\0${name}`;
}
function parseMigrationFiles(files) {
  const errors = [];
  if (files.length === 0) errors.push("Add at least one .sql migration file.");
  if (files.length > SQL_IMPORT_LIMITS.maxFiles) {
    errors.push(
      `Too many files: at most ${SQL_IMPORT_LIMITS.maxFiles} .sql files can be imported at once.`
    );
  }
  let totalBytes = 0;
  const seenNames = /* @__PURE__ */ new Set();
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith(".sql")) {
      errors.push(`\u201C${file.name}\u201D is not a .sql file. Only .sql migration files are supported.`);
    }
    if (seenNames.has(file.name.toLowerCase())) {
      errors.push(`\u201C${file.name}\u201D is selected more than once; file names must stay unique for provenance.`);
    }
    seenNames.add(file.name.toLowerCase());
    if (file.size > SQL_IMPORT_LIMITS.maxFileBytes) {
      errors.push(
        `\u201C${file.name}\u201D is larger than ${SQL_IMPORT_LIMITS.maxFileBytes / 1024} KB and was not read.`
      );
    }
    if (file.size > 0 && file.text.includes("\0")) {
      errors.push(`\u201C${file.name}\u201D appears to be binary (contains a NUL character) and was not read.`);
    }
    totalBytes += file.size;
  }
  if (totalBytes > SQL_IMPORT_LIMITS.maxTotalBytes) {
    errors.push(
      `The combined file size is larger than ${SQL_IMPORT_LIMITS.maxTotalBytes / (1024 * 1024)} MB.`
    );
  }
  const warnings = [];
  const split = [];
  for (const file of files) {
    const result = splitSqlStatements(file.name, file.text);
    warnings.push(...result.warnings);
    split.push({ file, statements: result.statements });
  }
  const totalStatements = split.reduce((total, item) => total + item.statements.length, 0);
  if (totalStatements === 0 && errors.length === 0) {
    errors.push("No SQL statements were found in the selected files.");
  }
  if (totalStatements > SQL_IMPORT_LIMITS.maxStatements) {
    errors.push(
      `Too many statements: at most ${SQL_IMPORT_LIMITS.maxStatements} SQL statements can be analysed at once.`
    );
  }
  if (errors.length > 0) return { inventory: null, errors };
  const tables = /* @__PURE__ */ new Map();
  const policyEvents = [];
  let searchSchema = "public";
  const statements = [];
  const views = /* @__PURE__ */ new Map();
  const ensureTable = (schema, name, location) => {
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
        rls: "not-found",
        rlsLocations: [],
        forced: false,
        definedInFiles: false,
        policies: /* @__PURE__ */ new Map(),
        locations: []
      };
      tables.set(key, table);
    }
    if (!table.locations.some((item) => item.file === location.file && item.statement === location.statement)) {
      table.locations.push(location);
    }
    return table;
  };
  const record = (statement, kind, status, summary) => {
    statements.push({ location: locationOf(statement), kind, status, summary });
    if (status === "unsupported") {
      warnings.push(
        `${statement.file}:${statement.line}: unsupported statement (${kind}) \u2014 needs review.`
      );
    }
  };
  const readSecurityInvoker = (tokens, openIndex) => {
    if (!isPunct(tokens[openIndex], "(")) return null;
    const close = findClosingParen(tokens, openIndex);
    if (close === -1) return null;
    for (let index = openIndex + 1; index < close; index += 1) {
      if (!isWord(tokens[index], "SECURITY_INVOKER")) continue;
      let valueIndex = index + 1;
      if (isPunct(tokens[valueIndex], "=")) valueIndex += 1;
      const value = tokenAt(tokens, valueIndex);
      if (!value || isPunct(value, ",") || isPunct(value, ")")) return true;
      const text = value.value.toLowerCase().replace(/'/g, "");
      return ["true", "on", "1", "yes"].includes(text);
    }
    return null;
  };
  const parseCreateView = (statement, tokens, index, materialized) => {
    let cursor = index;
    if (isWord(tokens[cursor], "IF") && isWord(tokens[cursor + 1], "NOT") && isWord(tokens[cursor + 2], "EXISTS")) {
      cursor += 3;
    }
    const qualified2 = readQualifiedName(tokens, cursor, searchSchema);
    if (!qualified2) {
      record(statement, "CREATE VIEW", "warning", "Could not read the view name.");
      return;
    }
    cursor = qualified2.next;
    if (isPunct(tokens[cursor], "(")) {
      const close = findClosingParen(tokens, cursor);
      cursor = close === -1 ? cursor : close + 1;
    }
    let securityInvoker = false;
    if (isWord(tokens[cursor], "WITH")) {
      securityInvoker = readSecurityInvoker(tokens, cursor + 1) ?? false;
    }
    const sources = [];
    for (let position = cursor; position < tokens.length; position += 1) {
      if (!isWord(tokens[position], "FROM") && !isWord(tokens[position], "JOIN")) continue;
      let start = position + 1;
      if (isWord(tokens[start], "ONLY") || isWord(tokens[start], "LATERAL")) start += 1;
      const source = readQualifiedName(tokens, start, searchSchema);
      if (source) {
        const key2 = `${source.schema}.${source.name}`;
        if (!sources.includes(key2)) sources.push(key2);
      }
    }
    const key = tableKey(qualified2.schema, qualified2.name);
    views.set(key, {
      schema: qualified2.schema,
      name: qualified2.name,
      displayName: displayNameFor(qualified2.schema, qualified2.name),
      materialized,
      securityInvoker: materialized ? false : securityInvoker,
      sources,
      location: locationOf(statement)
    });
    record(
      statement,
      materialized ? "CREATE MATERIALIZED VIEW" : "CREATE VIEW",
      "parsed",
      `View ${displayNameFor(qualified2.schema, qualified2.name)}${securityInvoker && !materialized ? " (security_invoker)" : ""}.`
    );
  };
  const parseAlterView = (statement, tokens) => {
    let cursor = 2;
    if (isWord(tokens[cursor], "IF") && isWord(tokens[cursor + 1], "EXISTS")) cursor += 2;
    const qualified2 = readQualifiedName(tokens, cursor, searchSchema);
    const view = qualified2 ? views.get(tableKey(qualified2.schema, qualified2.name)) : void 0;
    if (qualified2 && view && isWord(tokens[qualified2.next], "SET")) {
      const value = readSecurityInvoker(tokens, qualified2.next + 1);
      if (value !== null && !view.materialized) view.securityInvoker = value;
    }
    record(statement, "ALTER VIEW", "parsed", "View change (only security_invoker is modelled).");
  };
  const NOT_RLS_RELEVANT = [
    ["GRANT"],
    ["REVOKE"],
    ["COMMENT"],
    ["CREATE", "INDEX"],
    ["CREATE", "UNIQUE"],
    ["CREATE", "EXTENSION"],
    ["CREATE", "SEQUENCE"],
    ["CREATE", "TYPE"],
    ["CREATE", "SCHEMA"],
    ["CREATE", "DOMAIN"],
    ["ALTER", "SEQUENCE"],
    ["ALTER", "DEFAULT"],
    ["ALTER", "TYPE"],
    ["ALTER", "SCHEMA"],
    ["DROP", "INDEX"],
    ["DROP", "TYPE"],
    ["DROP", "SEQUENCE"]
  ];
  const parseCreateTable = (statement, tokens) => {
    let index = 1;
    while (isWord(tokens[index], "UNLOGGED") || isWord(tokens[index], "TEMP") || isWord(tokens[index], "TEMPORARY")) {
      index += 1;
    }
    if (!isWord(tokens[index], "TABLE")) {
      record(statement, "CREATE", "unsupported", "CREATE variant is not supported for static import.");
      return;
    }
    index += 1;
    if (isWord(tokens[index], "IF") && isWord(tokens[index + 1], "NOT") && isWord(tokens[index + 2], "EXISTS")) {
      index += 3;
    }
    const qualified2 = readQualifiedName(tokens, index, searchSchema);
    if (!qualified2) {
      record(statement, "CREATE TABLE", "warning", "Could not read the table name.");
      return;
    }
    if (!isPunct(tokens[qualified2.next], "(")) {
      record(statement, "CREATE TABLE", "warning", `Table ${qualified2.name} has no readable column list.`);
      return;
    }
    const close = findClosingParen(tokens, qualified2.next);
    if (close === -1) {
      record(
        statement,
        "CREATE TABLE",
        "warning",
        `Table ${qualified2.name} is missing a closing parenthesis \u2014 needs review.`
      );
      return;
    }
    const items = splitTableItems(tokens, qualified2.next);
    if (!items) {
      record(statement, "CREATE TABLE", "warning", `Table ${qualified2.name} could not be read.`);
      return;
    }
    const columns = [];
    const foreignKeys = [];
    let declaredPrimaryKey = [];
    let columnWarning = false;
    for (const item of items) {
      const head = tokenAt(item, 0);
      if (!head) continue;
      if (head.kind === "word" && ["CONSTRAINT", "PRIMARY", "UNIQUE", "CHECK", "FOREIGN", "EXCLUDE", "LIKE"].includes(head.value.toUpperCase())) {
        if (head.value.toUpperCase() === "LIKE") columnWarning = true;
        const constraint = readTableConstraint(item);
        if (constraint?.primaryKey) {
          if (declaredPrimaryKey.length === 0) declaredPrimaryKey = constraint.primaryKey;
          else if (declaredPrimaryKey.join(",") !== constraint.primaryKey.join(",")) columnWarning = true;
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
        else if (declaredPrimaryKey.join(",") !== parsed.primaryKey.join(",")) columnWarning = true;
      }
      if (parsed.foreignKey) foreignKeys.push(parsed.foreignKey);
    }
    const location = locationOf(statement);
    const table = ensureTable(qualified2.schema, qualified2.name, location);
    if (table.definedInFiles) {
      record(
        statement,
        "CREATE TABLE",
        "warning",
        `Table ${table.displayName} is declared more than once in the supplied files.`
      );
      warnings.push(
        `${statement.file}:${statement.line}: duplicate CREATE TABLE for ${table.displayName}; the first definition was kept.`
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
      "CREATE TABLE",
      columnWarning ? "warning" : "parsed",
      `Table ${table.displayName} (${columns.length} column${columns.length === 1 ? "" : "s"}).`
    );
    if (columnWarning) {
      warnings.push(
        `${statement.file}:${statement.line}: one or more columns in ${table.displayName} could not be read \u2014 needs review.`
      );
    }
  };
  const parseAlterTable = (statement, tokens) => {
    let index = 2;
    if (isWord(tokens[index], "IF") && isWord(tokens[index + 1], "EXISTS")) index += 2;
    if (isWord(tokens[index], "ONLY")) index += 1;
    const qualified2 = readQualifiedName(tokens, index, searchSchema);
    if (!qualified2) {
      record(statement, "ALTER TABLE", "warning", "Could not read the table name.");
      return;
    }
    const rest = tokens.slice(qualified2.next);
    const location = locationOf(statement);
    const table = ensureTable(qualified2.schema, qualified2.name, location);
    let supported = true;
    const notes = [];
    const isRowLevelSecurity = (action, index2) => action.length === index2 + 3 && isWord(action[index2], "ROW") && isWord(action[index2 + 1], "LEVEL") && isWord(action[index2 + 2], "SECURITY");
    for (const action of splitTopLevelTokens(rest)) {
      const first = action[0];
      if ((isWord(first, "ENABLE") || isWord(first, "DISABLE")) && isRowLevelSecurity(action, 1)) {
        const state = isWord(first, "ENABLE") ? "enabled" : "disabled";
        table.rls = state;
        if (!table.rlsLocations.includes(location)) table.rlsLocations.push(location);
        notes.push(`ROW LEVEL SECURITY ${state.toUpperCase()}`);
        continue;
      }
      if (isWord(first, "FORCE") && isRowLevelSecurity(action, 1)) {
        table.forced = true;
        notes.push("ROW LEVEL SECURITY FORCED");
        continue;
      }
      if (isWord(first, "NO") && isWord(action[1], "FORCE") && isRowLevelSecurity(action, 2)) {
        table.forced = false;
        notes.push("ROW LEVEL SECURITY NO FORCE");
        continue;
      }
      if (isWord(first, "OWNER") && isWord(action[1], "TO") && action.length === 3) {
        notes.push("owner changed (no column or policy effect)");
        continue;
      }
      if (isWord(first, "ADD")) {
        let index2 = 1;
        if (isWord(action[index2], "COLUMN")) index2 += 1;
        if (isWord(action[index2], "IF") && isWord(action[index2 + 1], "NOT") && isWord(action[index2 + 2], "EXISTS")) {
          index2 += 3;
        }
        if (isWord(action[index2], "CONSTRAINT")) {
          index2 += 1;
          if (action[index2] && (action[index2].kind === "word" || action[index2].kind === "identifier")) {
            index2 += 1;
          }
        }
        if (isWord(action[index2], "PRIMARY") && isWord(action[index2 + 1], "KEY")) {
          const list = readIdentifierList(action, index2 + 2);
          if (!list || !applyPrimaryKey(table, list.names)) {
            supported = false;
          } else {
            notes.push(`added primary key (${list.names.join(", ")})`);
          }
          continue;
        }
        if (isWord(action[index2], "FOREIGN") && isWord(action[index2 + 1], "KEY")) {
          const columns = readIdentifierList(action, index2 + 2);
          const foreign = columns ? readForeignKey(action, columns.next, columns.names) : null;
          if (!foreign) {
            supported = false;
          } else {
            table.foreignKeys.push(foreign.foreignKey);
            notes.push(`added foreign key on (${foreign.foreignKey.columns.join(", ")})`);
          }
          continue;
        }
        const parsed = parseColumnDefinition(action.slice(index2), statement.text);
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
      if (isWord(first, "ALTER")) {
        let index2 = 1;
        if (isWord(action[index2], "COLUMN")) index2 += 1;
        const columnToken = tokenAt(action, index2);
        const column = columnToken && (columnToken.kind === "word" || columnToken.kind === "identifier") ? table.columns.find((item) => item.name === normalizeName(columnToken)) : void 0;
        const change = action[index2 + 1];
        if (!column) {
          supported = false;
          continue;
        }
        if (isWord(change, "SET") && isWord(action[index2 + 2], "NOT")) {
          if (!isWord(action[index2 + 3], "NULL")) {
            supported = false;
            continue;
          }
          column.nullable = false;
          notes.push(`set ${column.name} NOT NULL`);
        } else if (isWord(change, "DROP") && isWord(action[index2 + 2], "NOT")) {
          if (!isWord(action[index2 + 3], "NULL")) {
            supported = false;
            continue;
          }
          column.nullable = true;
          notes.push(`dropped NOT NULL on ${column.name}`);
        } else if (isWord(change, "SET") && isWord(action[index2 + 2], "DEFAULT")) {
          column.hasDefault = true;
          notes.push(`set a default on ${column.name}`);
        } else if (isWord(change, "DROP") && isWord(action[index2 + 2], "DEFAULT")) {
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
      "ALTER TABLE",
      supported ? "parsed" : "unsupported",
      supported ? `${table.displayName}: ${notes.join("; ") || "table altered"}.` : `ALTER TABLE ${table.displayName} contains a change that is not modelled \u2014 fixture metadata is incomplete.`
    );
  };
  const parseCreatePolicy = (statement, tokens) => {
    let index = 2;
    if (isWord(tokens[index], "IF") && isWord(tokens[index + 1], "NOT") && isWord(tokens[index + 2], "EXISTS")) {
      index += 3;
    }
    const nameToken = tokenAt(tokens, index);
    if (!nameToken || nameToken.kind !== "word" && nameToken.kind !== "identifier") {
      record(statement, "CREATE POLICY", "warning", "Could not read the policy name.");
      return;
    }
    const policyName = normalizeName(nameToken);
    index += 1;
    if (!isWord(tokens[index], "ON")) {
      record(statement, "CREATE POLICY", "warning", `Policy ${policyName} is missing ON <table>.`);
      return;
    }
    index += 1;
    const qualified2 = readQualifiedName(tokens, index, searchSchema);
    if (!qualified2) {
      record(statement, "CREATE POLICY", "warning", `Policy ${policyName} has no readable target table.`);
      return;
    }
    index = qualified2.next;
    let command = "ALL";
    let mode = "PERMISSIVE";
    let roles = ["PUBLIC"];
    let using = null;
    let withCheck = null;
    let truncated = false;
    let needsReview = false;
    while (index < tokens.length) {
      const token = tokens[index];
      if (isWord(token, "AS")) {
        const next = tokenAt(tokens, index + 1);
        if (next?.kind === "word" && POLICY_MODES.includes(next.value.toUpperCase())) {
          mode = next.value.toUpperCase();
          index += 2;
        } else {
          needsReview = true;
          index += 1;
        }
        continue;
      }
      if (isWord(token, "FOR")) {
        const next = tokenAt(tokens, index + 1);
        if (next?.kind === "word" && POLICY_COMMANDS.includes(next.value.toUpperCase())) {
          command = next.value.toUpperCase();
          index += 2;
        } else {
          needsReview = true;
          index += 1;
        }
        continue;
      }
      if (isWord(token, "TO")) {
        index += 1;
        const parsedRoles = [];
        while (index < tokens.length) {
          const roleToken = tokens[index];
          if (roleToken.kind !== "word" && roleToken.kind !== "identifier") break;
          if (roleToken.kind === "word" && POLICY_CLAUSES.has(roleToken.value.toUpperCase())) break;
          parsedRoles.push(normalizeRole(roleToken));
          index += 1;
          if (isPunct(tokens[index], ",")) {
            index += 1;
            continue;
          }
          break;
        }
        if (parsedRoles.length > 0) roles = parsedRoles;
        else needsReview = true;
        continue;
      }
      if (isWord(token, "USING")) {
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
      if (isWord(token, "WITH")) {
        if (isWord(tokens[index + 1], "CHECK")) {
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
    const table = ensureTable(qualified2.schema, qualified2.name, location);
    if (!table.definedInFiles) {
      warnings.push(
        `${statement.file}:${statement.line}: policy ${policyName} targets ${table.displayName}, which is not defined in the supplied files (incomplete migration set?).`
      );
    }
    const key = policyName;
    const duplicate = table.policies.has(key);
    const policy = {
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
      location
    };
    table.policies.set(key, policy);
    policyEvents.push({
      action: "created",
      policyName,
      schema: table.schema,
      table: table.name,
      location,
      note: duplicate ? "Replaced a policy with the same name." : "Created in the supplied files."
    });
    if (duplicate) {
      needsReview = true;
      warnings.push(
        `${statement.file}:${statement.line}: CREATE POLICY ${policyName} reuses a policy name already active on ${table.displayName} \u2014 needs review.`
      );
    }
    record(
      statement,
      "CREATE POLICY",
      needsReview ? "warning" : "parsed",
      `${policyName} on ${table.displayName} (${mode} ${command}${roles.length ? `, ${roles.join(", ")}` : ""}).`
    );
  };
  const parseAlterPolicy = (statement, tokens) => {
    let index = 2;
    const nameToken = tokenAt(tokens, index);
    if (!nameToken || nameToken.kind !== "word" && nameToken.kind !== "identifier") {
      record(statement, "ALTER POLICY", "warning", "Could not read the policy name.");
      return;
    }
    const policyName = normalizeName(nameToken);
    index += 1;
    if (!isWord(tokens[index], "ON")) {
      record(statement, "ALTER POLICY", "warning", `Policy ${policyName} is missing ON <table>.`);
      return;
    }
    index += 1;
    const qualified2 = readQualifiedName(tokens, index, searchSchema);
    if (!qualified2) {
      record(statement, "ALTER POLICY", "warning", `Policy ${policyName} has no readable target table.`);
      return;
    }
    index = qualified2.next;
    const table = tables.get(tableKey(qualified2.schema, qualified2.name));
    const policy = table?.policies.get(policyName);
    if (!table || !policy) {
      warnings.push(
        `${statement.file}:${statement.line}: ALTER POLICY ${policyName} targets a policy not present in the supplied files (incomplete migration set?).`
      );
      record(
        statement,
        "ALTER POLICY",
        "warning",
        `Policy ${policyName} was not found on ${displayNameFor(qualified2.schema, qualified2.name)}.`
      );
      return;
    }
    let renamedTo = null;
    let needsReview = false;
    while (index < tokens.length) {
      const token = tokens[index];
      if (isWord(token, "TO")) {
        index += 1;
        const parsedRoles = [];
        while (index < tokens.length) {
          const roleToken = tokens[index];
          if (roleToken.kind !== "word" && roleToken.kind !== "identifier") break;
          if (roleToken.kind === "word" && POLICY_CLAUSES.has(roleToken.value.toUpperCase())) break;
          parsedRoles.push(normalizeRole(roleToken));
          index += 1;
          if (isPunct(tokens[index], ",")) {
            index += 1;
            continue;
          }
          break;
        }
        if (parsedRoles.length > 0) policy.roles = parsedRoles;
        else needsReview = true;
        continue;
      }
      if (isWord(token, "USING")) {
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
      if (isWord(token, "WITH")) {
        if (isWord(tokens[index + 1], "CHECK")) {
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
      if (isWord(token, "RENAME")) {
        if (isWord(tokens[index + 1], "TO")) {
          const next = tokenAt(tokens, index + 2);
          if (next && (next.kind === "word" || next.kind === "identifier")) {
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
          `${statement.file}:${statement.line}: RENAME POLICY ${policyName} collides with an existing policy name on ${table.displayName}.`
        );
      }
      policyEvents.push({
        action: "renamed",
        policyName: renamedTo,
        schema: table.schema,
        table: table.name,
        location,
        note: `Renamed from ${policyName} in the supplied files.`
      });
    } else {
      policyEvents.push({
        action: "altered",
        policyName: policy.name,
        schema: table.schema,
        table: table.name,
        location,
        note: "Altered in the supplied files."
      });
    }
    record(
      statement,
      "ALTER POLICY",
      needsReview ? "warning" : "parsed",
      `Policy ${renamedTo ?? policyName} on ${table.displayName}.`
    );
  };
  const parseDropPolicy = (statement, tokens) => {
    let index = 2;
    let ifExists = false;
    if (isWord(tokens[index], "IF") && isWord(tokens[index + 1], "EXISTS")) {
      ifExists = true;
      index += 2;
    }
    const nameToken = tokenAt(tokens, index);
    if (!nameToken || nameToken.kind !== "word" && nameToken.kind !== "identifier") {
      record(statement, "DROP POLICY", "warning", "Could not read the policy name.");
      return;
    }
    const policyName = normalizeName(nameToken);
    index += 1;
    if (!isWord(tokens[index], "ON")) {
      record(statement, "DROP POLICY", "warning", `Policy ${policyName} is missing ON <table>.`);
      return;
    }
    index += 1;
    const qualified2 = readQualifiedName(tokens, index, searchSchema);
    if (!qualified2) {
      record(statement, "DROP POLICY", "warning", `Policy ${policyName} has no readable target table.`);
      return;
    }
    const location = locationOf(statement);
    const table = tables.get(tableKey(qualified2.schema, qualified2.name));
    const existed = table?.policies.delete(policyName) ?? false;
    if (!existed) {
      if (!ifExists) {
        warnings.push(
          `${statement.file}:${statement.line}: DROP POLICY ${policyName} targets a policy not present in the supplied files (incomplete migration set?).`
        );
        record(
          statement,
          "DROP POLICY",
          "warning",
          `Policy ${policyName} was not found on ${displayNameFor(qualified2.schema, qualified2.name)}.`
        );
        return;
      }
      record(
        statement,
        "DROP POLICY",
        "parsed",
        `DROP POLICY IF EXISTS ${policyName} had no matching policy in the supplied files.`
      );
      return;
    }
    policyEvents.push({
      action: "dropped",
      policyName,
      schema: qualified2.schema,
      table: qualified2.name,
      location,
      note: "Dropped in the supplied files."
    });
    record(
      statement,
      "DROP POLICY",
      "parsed",
      `Policy ${policyName} dropped on ${displayNameFor(qualified2.schema, qualified2.name)}.`
    );
  };
  const parseDropTable = (statement, tokens) => {
    let index = 2;
    let ifExists = false;
    if (isWord(tokens[index], "IF") && isWord(tokens[index + 1], "EXISTS")) {
      ifExists = true;
      index += 2;
    }
    const location = locationOf(statement);
    const notes = [];
    let needsReview = false;
    for (; ; ) {
      const qualified2 = readQualifiedName(tokens, index, searchSchema);
      if (!qualified2) {
        needsReview = true;
        break;
      }
      const key = tableKey(qualified2.schema, qualified2.name);
      const label = displayNameFor(qualified2.schema, qualified2.name);
      const table = tables.get(key);
      if (table) {
        tables.delete(key);
        for (const policy of table.policies.values()) {
          policyEvents.push({
            action: "dropped",
            policyName: policy.name,
            schema: table.schema,
            table: table.name,
            location,
            note: `Dropped with DROP TABLE ${label} in the supplied files.`
          });
        }
        notes.push(`${label} dropped with ${table.policies.size} ${table.policies.size === 1 ? "policy" : "policies"}`);
      } else if (ifExists) {
        notes.push(`${label} had no matching table in the supplied files`);
      } else {
        needsReview = true;
        notes.push(`${label} was not found in the supplied files`);
        warnings.push(
          `${statement.file}:${statement.line}: DROP TABLE ${label} targets a table not present in the supplied files (incomplete migration set?).`
        );
      }
      index = qualified2.next;
      if (!isPunct(tokens[index], ",")) break;
      index += 1;
    }
    if (isWord(tokens[index], "CASCADE") || isWord(tokens[index], "RESTRICT")) index += 1;
    if (index < tokens.length) needsReview = true;
    record(
      statement,
      "DROP TABLE",
      needsReview ? "warning" : "parsed",
      `${notes.join("; ") || "Could not read the table name"}.`
    );
  };
  const DO_DDL_WORDS = /* @__PURE__ */ new Set(["policy", "security", "alter", "create", "drop", "execute", "grant", "revoke"]);
  const doBlocks = [];
  const parseDoBlock = (statement) => {
    const words = new Set(statement.text.toLowerCase().match(/[a-z_][a-z0-9_$]*/g) ?? []);
    if ([...DO_DDL_WORDS].some((word) => words.has(word))) doBlocks.push({ words, statement });
    record(statement, "DO", "unsupported", "DO block is not executed or modelled; tables it names need review.");
  };
  const applySearchPath = (statement, kind, names) => {
    if (names === null) {
      record(statement, kind, "warning", `search_path is not a literal; unqualified names still resolve to ${searchSchema}.`);
      warnings.push(
        `${statement.file}:${statement.line}: search_path is set to a non-literal value; unqualified table names still resolve to ${searchSchema} \u2014 needs review.`
      );
      return;
    }
    searchSchema = firstSearchSchema(names);
    record(statement, kind, "parsed", `search_path set; unqualified table names resolve to ${searchSchema}.`);
  };
  const parseSearchPath = (statement, tokens) => {
    if (isWord(tokens[0], "RESET")) {
      if (!isWord(tokens[1], "SEARCH_PATH") || tokens.length !== 2) return false;
      applySearchPath(statement, "RESET", ["public"]);
      return true;
    }
    if (isWord(tokens[0], "SET")) {
      let index2 = isWord(tokens[1], "LOCAL") || isWord(tokens[1], "SESSION") ? 2 : 1;
      if (!isWord(tokens[index2], "SEARCH_PATH")) return false;
      index2 += 1;
      if (!isWord(tokens[index2], "TO") && !isPunct(tokens[index2], "=")) {
        applySearchPath(statement, "SET", null);
        return true;
      }
      index2 += 1;
      if (isWord(tokens[index2], "DEFAULT") && tokens.length === index2 + 1) {
        applySearchPath(statement, "SET", ["public"]);
        return true;
      }
      const names = [];
      for (; index2 < tokens.length; index2 += 2) {
        const token = tokens[index2];
        const literal = plainStringValue(token);
        if (literal !== null) names.push(literal);
        else if (token.kind === "word" || token.kind === "identifier") names.push(normalizeName(token));
        else break;
        if (index2 + 1 < tokens.length && !isPunct(tokens[index2 + 1], ",")) break;
      }
      applySearchPath(statement, "SET", index2 >= tokens.length && names.length > 0 ? names : null);
      return true;
    }
    if (!isWord(tokens[0], "SELECT")) return false;
    let index = 1;
    if (isWord(tokens[1], "PG_CATALOG") && isPunct(tokens[2], ".")) index = 3;
    if (!isWord(tokens[index], "SET_CONFIG") || !isPunct(tokens[index + 1], "(") || plainStringValue(tokens[index + 2])?.toLowerCase() !== "search_path" || !isPunct(tokens[index + 3], ",")) {
      return false;
    }
    const value = plainStringValue(tokens[index + 4]);
    applySearchPath(
      statement,
      "SELECT SET_CONFIG",
      value !== null && isPunct(tokens[index + 5], ",") ? splitSearchPathList(value) : null
    );
    return true;
  };
  for (const { statements: fileStatements } of split) {
    searchSchema = "public";
    for (const statement of fileStatements) {
      const tokens = tokenizeStatement(statement.text, statement.line);
      const first = tokenAt(tokens, 0);
      const second = tokenAt(tokens, 1);
      if (!first || first.kind !== "word") {
        record(statement, "STATEMENT", "warning", "Statement could not be read.");
        continue;
      }
      const firstWord = first.value.toUpperCase();
      const secondWord = second?.kind === "word" ? second.value.toUpperCase() : "";
      const createWords = tokens.slice(1, 6).map((token) => token.kind === "word" ? token.value.toUpperCase() : "");
      let viewIndex = -1;
      let materializedView = false;
      if (firstWord === "CREATE") {
        let position = 0;
        if (createWords[0] === "OR" && createWords[1] === "REPLACE") position = 2;
        while (["TEMP", "TEMPORARY", "RECURSIVE"].includes(createWords[position] ?? "")) position += 1;
        if (createWords[position] === "VIEW") viewIndex = position + 2;
        if (createWords[position] === "MATERIALIZED" && createWords[position + 1] === "VIEW") {
          viewIndex = position + 3;
          materializedView = true;
        }
      }
      if (viewIndex !== -1) {
        parseCreateView(statement, tokens, viewIndex, materializedView);
      } else if (firstWord === "ALTER" && secondWord === "VIEW") {
        parseAlterView(statement, tokens);
      } else if (firstWord === "DROP" && (secondWord === "VIEW" || secondWord === "MATERIALIZED")) {
        let cursor = secondWord === "VIEW" ? 2 : 3;
        if (isWord(tokens[cursor], "IF") && isWord(tokens[cursor + 1], "EXISTS")) cursor += 2;
        while (cursor < tokens.length) {
          const name = readQualifiedName(tokens, cursor, searchSchema);
          if (!name) break;
          views.delete(tableKey(name.schema, name.name));
          if (!isPunct(tokens[name.next], ",")) break;
          cursor = name.next + 1;
        }
        record(statement, "DROP VIEW", "parsed", "View dropped.");
      } else if (NOT_RLS_RELEVANT.some(
        (words) => words.length === 1 ? firstWord === words[0] : firstWord === words[0] && secondWord === words[1]
      )) {
        record(
          statement,
          firstWord === "GRANT" || firstWord === "REVOKE" || firstWord === "COMMENT" ? firstWord : [firstWord, secondWord].filter(Boolean).join(" "),
          "parsed",
          "Not a row level security statement (skipped)."
        );
      } else if (firstWord === "CREATE" && secondWord === "TABLE") {
        parseCreateTable(statement, tokens);
      } else if (firstWord === "CREATE" && secondWord === "POLICY") {
        parseCreatePolicy(statement, tokens);
      } else if (firstWord === "ALTER" && secondWord === "TABLE") {
        parseAlterTable(statement, tokens);
      } else if (firstWord === "ALTER" && secondWord === "POLICY") {
        parseAlterPolicy(statement, tokens);
      } else if (firstWord === "DROP" && secondWord === "POLICY") {
        parseDropPolicy(statement, tokens);
      } else if (firstWord === "DROP" && secondWord === "TABLE") {
        parseDropTable(statement, tokens);
      } else if (firstWord === "DO") {
        parseDoBlock(statement);
      } else if (["SET", "RESET", "SELECT"].includes(firstWord) && parseSearchPath(statement, tokens)) {
      } else if (["BEGIN", "COMMIT", "ROLLBACK"].includes(firstWord)) {
        record(statement, firstWord, "parsed", "Transaction control (not analysed).");
      } else {
        const label = firstWord === "CREATE" && createWords[0] === "OR" && createWords[1] === "REPLACE" ? ["CREATE OR REPLACE", createWords[2]].filter(Boolean).join(" ") : [firstWord, secondWord].filter(Boolean).join(" ");
        record(
          statement,
          label,
          "unsupported",
          "Not a supported table/RLS/policy statement; no state was inferred."
        );
      }
    }
  }
  for (const { words, statement } of doBlocks) {
    for (const table of tables.values()) {
      if (!words.has(table.name.toLowerCase())) continue;
      table.columnsComplete = false;
      warnings.push(
        `${statement.file}:${statement.line}: DO block references ${table.displayName} next to DDL keywords; its columns, RLS state and policies are not modelled \u2014 needs review.`
      );
    }
  }
  const inventoryTables = Array.from(tables.values()).map((table) => ({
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
    locations: table.locations
  })).sort((a, b) => a.displayName.localeCompare(b.displayName));
  const inventory = {
    version: 2,
    importedAt: (/* @__PURE__ */ new Date()).toISOString(),
    files: split.map(({ file, statements: fileStatements }) => ({
      name: file.name,
      size: file.size,
      statements: fileStatements.length
    })),
    tables: inventoryTables,
    views: Array.from(views.values()).sort((a, b) => a.displayName.localeCompare(b.displayName)),
    policyEvents,
    statements,
    warnings,
    stats: {
      totalStatements,
      parsed: statements.filter((statement) => statement.status === "parsed").length,
      needsReview: statements.filter((statement) => statement.status !== "parsed").length,
      tables: inventoryTables.length,
      policies: inventoryTables.reduce((total, table) => total + table.policies.length, 0),
      incompleteTables: inventoryTables.filter((table) => !table.definedInFiles).length
    }
  };
  return { inventory, errors: [] };
}

// src/lib/ciCheck.ts
var FAIL_ON = ["high", "medium", "low", "none"];
function parseFailOn(value) {
  const normalized = value.trim().toLowerCase();
  return FAIL_ON.find((item) => item === normalized) ?? null;
}
var LEVEL = {
  high: "error",
  medium: "warning",
  low: "notice"
};
function commandData(value) {
  return value.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}
function commandProperty(value) {
  return commandData(value).replace(/:/g, "%3A").replace(/,/g, "%2C");
}
function cell(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\|/g, "&#124;").replace(/`/g, "&#96;").replace(/[\r\n]+/g, " ");
}
function errorCommand(message) {
  return `::error title=RLSpect::${commandData(message)}`;
}
function joinPath(directory2, file) {
  const base = directory2.replace(/\\/g, "/");
  return base === "" || base === "." ? file : `${base.endsWith("/") ? base : `${base}/`}${file}`;
}
function annotation(finding, directory2) {
  const code = FINDING_RULE_CODES[finding.rule];
  const properties = [`title=${commandProperty(`${code} ${FINDING_SEVERITY_LABELS[finding.severity]}: ${finding.table}`)}`];
  if (finding.location) {
    properties.unshift(
      `file=${commandProperty(joinPath(directory2, finding.location.file))}`,
      `line=${finding.location.line}`
    );
  }
  const message = `${finding.title}. ${finding.risk} Fix: ${finding.fix}`;
  return `::${LEVEL[finding.severity]} ${properties.join(",")}::${commandData(message)}`;
}
function failsAt(severity, failOn2) {
  return failOn2 !== "none" && FINDING_SEVERITY_ORDER.indexOf(severity) <= FINDING_SEVERITY_ORDER.indexOf(failOn2);
}
function summaryMarkdown(findings, counts, options, fileCount, failed) {
  const lines = [
    "## RLSpect RLS check",
    "",
    `${failed ? "Failed" : "Passed"}: ${findings.length} finding${findings.length === 1 ? "" : "s"} in ${fileCount} migration file${fileCount === 1 ? "" : "s"} (fails on: ${options.failOn}).`,
    "",
    "| High | Medium | Low |",
    "| --- | --- | --- |",
    `| ${counts.high} | ${counts.medium} | ${counts.low} |`
  ];
  if (findings.length > 0) {
    lines.push("", "| Severity | Rule | Table | Policy | Where | Finding |", "| --- | --- | --- | --- | --- | --- |");
    for (const finding of findings) {
      const where = finding.location ? `${finding.location.file}:${finding.location.line}` : "";
      lines.push(
        `| ${FINDING_SEVERITY_LABELS[finding.severity]} | ${FINDING_RULE_CODES[finding.rule]} | ${cell(finding.table)} | ${cell(finding.policy ?? "")} | ${cell(where)} | ${cell(finding.title)} |`
      );
    }
  }
  lines.push(
    "",
    "RLSpect reads the SQL in these files only. Policies made in the dashboard or in files outside this folder are not seen, and a pass is not proof that the database is safe.",
    ""
  );
  return lines.join("\n");
}
function runCiCheck(files, options) {
  const { inventory, errors } = parseMigrationFiles(files);
  const counts = { high: 0, medium: 0, low: 0 };
  if (!inventory || errors.length > 0) {
    const summary = [
      "## RLSpect RLS check",
      "",
      "Failed: the migration files could not be read.",
      "",
      ...errors.map((error) => `- ${cell(error)}`),
      ""
    ].join("\n");
    return { failed: true, errors, findings: [], counts, annotations: errors.map(errorCommand), summary };
  }
  const findings = findStaticRisks(inventory);
  const found = countBySeverity(findings);
  const failed = findings.some((finding) => failsAt(finding.severity, options.failOn));
  return {
    failed,
    errors: [],
    findings,
    counts: found,
    annotations: findings.map((finding) => annotation(finding, options.directory)),
    summary: summaryMarkdown(findings, found, options, files.length, failed)
  };
}

// scripts/rlspect-action.mts
function input(name, fallback) {
  const value = process.env[`INPUT_${name}`]?.trim();
  return value === void 0 || value === "" ? fallback : value;
}
var directory = process.argv[2] ?? input("MIGRATIONS", "supabase/migrations");
var failOnInput = input("FAIL-ON", "high");
var failOn = parseFailOn(failOnInput);
function finish(summary, outputs, failed) {
  const summaryFile = process.env["GITHUB_STEP_SUMMARY"];
  if (summaryFile) appendFileSync(summaryFile, summary);
  else console.log(summary);
  const outputFile = process.env["GITHUB_OUTPUT"];
  if (outputFile) {
    appendFileSync(outputFile, Object.entries(outputs).map(([key, value]) => `${key}=${value}
`).join(""));
  }
  process.exitCode = failed ? 1 : 0;
}
if (failOn === null) {
  console.log(errorCommand(`fail-on must be high, medium, low or none (got "${failOnInput}").`));
  process.exitCode = 1;
} else {
  let names = [];
  try {
    names = readdirSync(directory).filter((name) => name.toLowerCase().endsWith(".sql")).sort();
  } catch {
    names = [];
  }
  if (names.length === 0) {
    console.log(errorCommand(`No .sql migration files found in ${directory}. Set the migrations input to your migrations folder.`));
    process.exitCode = 1;
  } else {
    const files = names.map((name) => {
      const text = readFileSync(join(directory, name), "utf8");
      return { name, size: Buffer.byteLength(text), text };
    });
    const result = runCiCheck(files, { failOn, directory });
    for (const line of result.annotations) console.log(line);
    const { high, medium, low } = result.counts;
    finish(
      result.summary,
      { high: String(high), medium: String(medium), low: String(low), total: String(result.findings.length) },
      result.failed
    );
  }
}

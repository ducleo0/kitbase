import type { ModuleManifest } from '../../sdk/src/module.js';
import { z } from 'zod';

/** A deliberately closed SQL subset: unsupported syntax must be reviewed first.
 * Strings/comments are tokens, never searched as SQL. Dynamic SQL, functions,
 * DML, search_path changes, table moves and cascading drops are not accepted.
 */
export function validateModuleMigration(
  manifest: Pick<ModuleManifest, 'id' | 'dependsOn'> &
    Partial<Pick<ModuleManifest, 'tables'>>,
  source: string,
): void {
  const fail = (detail: string): never => {
    throw new Error(`Module ${manifest.id} migration: ${detail}`);
  };
  const tokens: string[] = [];
  const lexer =
    /\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|[a-zA-Z_][a-zA-Z_0-9]*|[0-9]+|[().,;:[\]+\-=<>]/gy;
  let position = 0;
  while (position < source.length) {
    lexer.lastIndex = position;
    const match = lexer.exec(source);
    if (!match) return fail(`unsupported SQL at offset ${String(position)}`);
    const token = match[0];
    position = lexer.lastIndex;
    if (/^\s|^--|^\/\*/.test(token)) continue;
    tokens.push(/^["']/.test(token) ? token : token.toLowerCase());
  }
  const identifier = (token: string | undefined): string | undefined => {
    if (token?.startsWith('"')) return token.slice(1, -1).replaceAll('""', '"');
    return token && /^[a-z_][a-z_0-9]*$/.test(token) ? token : undefined;
  };
  const statements: string[][] = [];
  let current: string[] = [];
  for (const token of tokens) {
    if (token === ';') {
      statements.push(current);
      current = [];
    } else current.push(token);
  }
  statements.push(current);
  for (const statement of statements.filter((part) => part.length)) {
    const structuralParens = new Set<number>();
    const qualified = (at: number, reference = false): number => {
      const owner = identifier(statement[at]);
      const object = identifier(statement[at + 2]);
      const label = statement.slice(at, at + 3).join('');
      if (!owner || statement[at + 1] !== '.' || !object)
        return fail(
          `schema-qualified object required: ${statement[at] ?? '<missing>'}`,
        );
      if (
        owner !== manifest.id &&
        !(
          reference &&
          ((owner === 'identity' && ['workspace', 'member'].includes(object)) ||
            Object.hasOwn(manifest.dependsOn, owner))
        )
      )
        fail(
          `${reference ? 'undeclared dependency' : 'outside owned schema'}: ${label}`,
        );
      structuralParens.add(at + 3);
      return at + 3;
    };
    const skipExists = (at: number) =>
      statement[at] === 'if' ? at + (statement[at + 1] === 'not' ? 3 : 2) : at;
    // Even a literal invokes a domain's CHECK or a custom type's input function.
    // Accept only known catalog types, including their SQL aliases; ownership of
    // a custom type cannot prove that its implicit execution is contained.
    const columnType = (start: number): void => {
      let end = start;
      if (statement[end + 1] === '.') {
        if (identifier(statement[end]) !== 'pg_catalog')
          fail(
            `unsupported column type: ${statement.slice(start, start + 3).join('')}`,
          );
        end += 2;
      }
      const name = identifier(statement[end++]) ?? '';
      if (
        !name ||
        ![
          'uuid',
          'text',
          'boolean',
          'bool',
          'smallint',
          'int2',
          'integer',
          'int',
          'int4',
          'bigint',
          'int8',
          'numeric',
          'decimal',
          'real',
          'float4',
          'double',
          'float8',
          'character',
          'char',
          'varchar',
          'bpchar',
          'date',
          'time',
          'timetz',
          'timestamp',
          'timestamptz',
          'interval',
          'bytea',
          'json',
          'jsonb',
        ].includes(name)
      )
        fail(`unsupported column type: ${statement[start] ?? '<missing>'}`);
      if (name === 'double') {
        if (statement[end++] !== 'precision') fail('expected DOUBLE PRECISION');
      } else if (
        ['character', 'char'].includes(name) &&
        statement[end] === 'varying'
      )
        end++;
      if (statement[end] === '(') {
        const close = statement.indexOf(')', end);
        if (
          !/^[0-9]+(?: , [0-9]+)?$/.test(
            statement.slice(end + 1, close).join(' '),
          )
        )
          fail('column type modifiers accept only numeric literals');
        structuralParens.add(end);
        end = close + 1;
      }
      if (
        ['time', 'timestamp'].includes(name) &&
        ['with', 'without'].includes(statement[end] ?? '')
      ) {
        if (statement[end + 1] !== 'time' || statement[end + 2] !== 'zone')
          fail('expected WITH/WITHOUT TIME ZONE');
        end += 3;
      }
      while (statement[end] === '[' && statement[end + 1] === ']') end += 2;
      if (
        end < statement.length &&
        ![
          ',',
          ')',
          'not',
          'null',
          'default',
          'primary',
          'unique',
          'references',
          'check',
          'constraint',
          'using',
        ].includes(statement[end] ?? '')
      )
        fail(
          `unsupported column type clause: ${statement[end] ?? '<missing>'}`,
        );
    };
    const tableConstraint = (start: number) =>
      ['constraint', 'primary', 'foreign', 'unique', 'check'].includes(
        statement[start] ?? '',
      );
    const [verb, kind] = statement;
    // Closed, metadata-checked AST for an integer CASE plus a calendar delta.
    // Names, enum members, offsets and epoch belong to the module (ADR-018 §7–8).
    // No general SQL expression/function parser or module-specific names here.
    if (statement[8] === 'integer' && statement[9] === 'generated') {
      // Two approved integer generated forms (ADR-026 §2.1). The ADR-018 §7–8
      // CASE-plus-calendar-delta form wraps the whole expression in a second
      // parenthesis; the derived difference form is `(a - b)`.
      if (statement[13] === '(') {
        let at = 0;
        const take = (...expected: string[]): void => {
          for (const token of expected)
            if (statement[at++] !== token)
              fail('unsupported generated integer expression');
        };
        const name = (): string => {
          const value = identifier(statement[at++]);
          if (!value)
            return fail('generated integer requires a column identifier');
          return value;
        };
        const literal = (): string => {
          const value = statement[at++];
          if (!value || !/^'(?:''|[^'])*'$/.test(value))
            return fail('generated integer requires a string literal');
          return value.slice(1, -1).replaceAll("''", "'");
        };
        const integer = (): void => {
          const value = statement[at++];
          if (!value || !/^[0-9]+$/.test(value) || Number(value) > 2147483647)
            fail('generated integer requires an int32 literal');
        };
        take('alter', 'table');
        const owner = name();
        take('.');
        const table = name();
        take('add', 'column');
        const target = name();
        take('integer', 'generated', 'always', 'as', '(', '(', 'case', 'when');
        const enumColumn = name();
        take('in', '(');
        const members = [literal()];
        while (statement[at] === ',') {
          take(',');
          members.push(literal());
        }
        take(')', 'then');
        integer();
        take('else');
        integer();
        take('end', ')', '+', 'coalesce', '(');
        const dateColumn = name();
        take('-', 'date');
        if (!z.iso.date().safeParse(literal()).success)
          fail('generated integer requires an ISO calendar date literal');
        take(',');
        integer();
        take(')', ')', 'stored');
        if (at !== statement.length)
          fail('unexpected tokens after generated integer expression');
        if (owner !== manifest.id)
          fail('generated column outside owned schema');
        const columns = Object.hasOwn(manifest.tables ?? {}, table)
          ? manifest.tables?.[table]?.columns
          : undefined;
        const column = (key: string) =>
          columns && Object.hasOwn(columns, key) ? columns[key] : undefined;
        if (column(target)?.kind !== 'int' || !column(target)?.readOnly)
          fail('generated integer target must be a declared read-only int');
        const source = column(enumColumn);
        if (
          source?.kind !== 'enum' ||
          !members.every((member) => source.enumValues?.includes(member))
        )
          fail('generated integer CASE requires declared enum members');
        if (column(dateColumn)?.kind !== 'date')
          fail('generated integer delta requires a declared date column');
        continue;
      }
      // Derived difference (ADR-026 §2.1): `available = on_hand - reserved`.
      // Closed grammar: two declared int columns of the same owned table.
      let at = 0;
      const take = (...expected: string[]): void => {
        for (const token of expected)
          if (statement[at++] !== token)
            fail('unsupported generated difference expression');
      };
      const name = (): string => {
        const value = identifier(statement[at++]);
        if (!value)
          return fail('generated difference requires a column identifier');
        return value;
      };
      take('alter', 'table');
      const owner = name();
      take('.');
      const table = name();
      take('add', 'column');
      const target = name();
      take('integer', 'generated', 'always', 'as', '(');
      const left = name();
      take('-');
      const right = name();
      take(')', 'stored');
      if (at !== statement.length)
        fail('unexpected tokens after generated difference expression');
      if (owner !== manifest.id) fail('generated column outside owned schema');
      const columns = Object.hasOwn(manifest.tables ?? {}, table)
        ? manifest.tables?.[table]?.columns
        : undefined;
      const column = (key: string) =>
        columns && Object.hasOwn(columns, key) ? columns[key] : undefined;
      if (
        column(target)?.kind !== 'int' ||
        (!column(target)?.readOnly && !column(target)?.derived)
      )
        fail('generated difference target must be a declared read-only int');
      if (
        left === target ||
        right === target ||
        column(left)?.kind !== 'int' ||
        column(right)?.kind !== 'int'
      )
        fail('generated difference requires declared int columns');
      continue;
    }
    // Derived threshold enum (ADR-026 §2.1): `status` is a generated text
    // column storing one of the module's declared enum members, chosen by
    // comparing an int expression against ordered thresholds. Closed grammar:
    // the left side is a declared int column or their difference, the right
    // side a non-negative int32 literal or a declared int column, the operator
    // is `<` or `<=`, and 1–5 WHEN branches with a mandatory ELSE are allowed.
    if (
      statement[8] === 'text' &&
      statement[9] === 'generated' &&
      statement[13] === 'case'
    ) {
      let at = 0;
      const take = (...expected: string[]): void => {
        for (const token of expected)
          if (statement[at++] !== token)
            fail('unsupported generated enum expression');
      };
      const name = (): string => {
        const value = identifier(statement[at++]);
        if (!value) return fail('generated enum requires a column identifier');
        return value;
      };
      const literal = (): string => {
        const value = statement[at++];
        if (!value || !/^'(?:''|[^'])*'$/.test(value))
          return fail('generated enum requires a string literal');
        return value.slice(1, -1).replaceAll("''", "'");
      };
      const integer = (): void => {
        const value = statement[at++];
        if (!value || !/^[0-9]+$/.test(value) || Number(value) > 2147483647)
          fail('generated enum requires an int32 threshold');
      };
      take('alter', 'table');
      const owner = name();
      take('.');
      const table = name();
      take('add', 'column');
      const target = name();
      take('text', 'generated', 'always', 'as', '(', 'case');
      const intColumns = new Set<string>();
      const members: string[] = [];
      let branches = 0;
      while (statement[at] === 'when') {
        branches++;
        if (branches > 5)
          fail('generated enum supports at most five WHEN branches');
        take('when');
        const left = [name()];
        if (statement[at] === '-') {
          take('-');
          left.push(name());
        }
        for (const source of left) intColumns.add(source);
        if (statement[at] === '<') {
          take('<');
          if (statement[at] === '=') take('=');
        } else {
          fail('generated enum threshold requires <= or <');
        }
        if (/^[0-9]+$/.test(statement[at] ?? '')) {
          integer();
        } else {
          intColumns.add(name());
        }
        take('then');
        members.push(literal());
      }
      if (branches === 0)
        fail('generated enum requires at least one WHEN branch');
      take('else');
      members.push(literal());
      take('end', ')', 'stored');
      if (at !== statement.length)
        fail('unexpected tokens after generated enum expression');
      if (owner !== manifest.id) fail('generated column outside owned schema');
      const columns = Object.hasOwn(manifest.tables ?? {}, table)
        ? manifest.tables?.[table]?.columns
        : undefined;
      const column = (key: string) =>
        columns && Object.hasOwn(columns, key) ? columns[key] : undefined;
      if (
        column(target)?.kind !== 'enum' ||
        (!column(target)?.readOnly && !column(target)?.derived)
      )
        fail('generated enum target must be a declared read-only enum');
      for (const source of intColumns)
        if (column(source)?.kind !== 'int')
          fail('generated enum requires declared int columns');
      if (
        !members.every((member) => column(target)?.enumValues?.includes(member))
      )
        fail('generated enum requires declared enum members');
      continue;
    }
    // Closed grammar for the approved search document builder. No arbitrary
    // expressions, casts, nested calls or cross-schema identifiers are allowed.
    const searchColumn = statement
      .join(' ')
      .match(
        /^alter table ([a-z_][a-z_0-9]*) \. ([a-z_][a-z_0-9]*) add column search_text text generated always as \( platform \. vn_search \( (array \[ [a-z_][a-z_0-9]*(?: , [a-z_][a-z_0-9]*)* \]|null) , (array \[ [a-z_][a-z_0-9]*(?: , [a-z_][a-z_0-9]*)* \]|null) \) \) stored$/,
      );
    if (searchColumn) {
      if (searchColumn[1] !== manifest.id)
        fail('search column outside owned schema');
      continue;
    }
    // The approved trigram index is a column list, not an executable DDL
    // expression. Keep this grammar closed to the private search document.
    const searchIndex = statement
      .join(' ')
      .match(
        /^create index [a-z_][a-z_0-9]* on ([a-z_][a-z_0-9]*) \. [a-z_][a-z_0-9]* using gin \( search_text public \. gin_trgm_ops \)$/,
      );
    if (searchIndex) {
      if (searchIndex[1] !== manifest.id)
        fail('search index outside owned schema');
      continue;
    }
    // ADR-021 §3, §8.3: the fixed constraint and GIN index (jsonb_ops) of the
    // `custom` column on a table declaring `custom`. Closed grammar only.
    const customColumn = statement
      .join(' ')
      .match(
        /^(?:alter table ([a-z_][a-z_0-9]*) \. ([a-z_][a-z_0-9]*) add constraint [a-z_][a-z_0-9]* check \( jsonb_typeof \( custom \) = 'object' and octet_length \( custom : : text \) < = 16384 \) not valid|create index [a-z_][a-z_0-9]* on ([a-z_][a-z_0-9]*) \. ([a-z_][a-z_0-9]*) using gin \( custom \))$/,
      );
    if (customColumn) {
      const owner = customColumn[1] ?? customColumn[3];
      const table = customColumn[2] ?? customColumn[4] ?? '';
      if (owner !== manifest.id) fail('custom column outside owned schema');
      if (manifest.tables && !manifest.tables[table]?.custom)
        fail(`custom column requires tables.${table}.custom`);
      continue;
    }
    // ADR-025 §3.1: a table declaring `relationTarget` gets the core delete
    // guard of Relation values. One owned table, nothing else in the call.
    if (verb === 'select' && statement[3] === 'register_relation_target') {
      const call = statement.join(' ');
      if (
        !/^select platform \. register_relation_target \( '[a-z_][a-z_0-9]*\.[a-z_][a-z_0-9]*' : : regclass \)$/.test(
          call,
        )
      )
        fail('unsupported platform.register_relation_target call');
      const target = (statement[5] ?? '').slice(1, -1);
      if (!target.startsWith(`${manifest.id}.`))
        fail(`outside owned schema: ${target}`);
      const table = target.slice(manifest.id.length + 1);
      if (manifest.tables && !manifest.tables[table]?.relationTarget)
        fail(`relation target requires tables.${table}.relationTarget`);
      continue;
    }
    // The other executable call is the existing C03-S02 registration API.
    if (verb === 'select') {
      const call = statement.join(' ');
      if (
        !/^select platform \. register_business_table \( '[a-z_][a-z_0-9]*\.[a-z_][a-z_0-9]*' : : regclass(?: , '[a-z_][a-z_0-9]*')?(?: , array \[ (?:'[a-z_][a-z_0-9]*'(?: , '[a-z_][a-z_0-9]*')* )?\])? \)$/.test(
          call,
        )
      )
        fail('only platform.register_business_table is allowed as SELECT');
      const target = (statement[5] ?? '').slice(1, -1);
      if (!target.startsWith(`${manifest.id}.`))
        fail(`outside owned schema: ${target}`);
      continue;
    }
    // ADR-026 §2.1: the only approved trigger is the append-only guard. Every
    // other trigger shape keeps the generic `unsupported statement` rejection.
    if (verb === 'create' && kind === 'trigger') {
      const appendOnlyTrigger = statement
        .join(' ')
        .match(
          /^create trigger [a-z_][a-z_0-9]* before update or delete on ([a-z_][a-z_0-9]*) \. ([a-z_][a-z_0-9]*) for each row execute function platform \. reject_row_change \( \)$/,
        );
      if (appendOnlyTrigger) {
        if (appendOnlyTrigger[1] !== manifest.id)
          fail('append-only trigger outside owned schema');
        if (!Object.hasOwn(manifest.tables ?? {}, appendOnlyTrigger[2] ?? ''))
          fail('append-only trigger requires a declared table');
        continue;
      }
      fail('unsupported statement: create trigger');
    }
    if (
      !['create', 'alter', 'drop'].includes(verb ?? '') ||
      !['schema', 'table', 'index', 'unique', 'sequence', 'type'].includes(
        kind ?? '',
      )
    )
      fail(`unsupported statement: ${statement.slice(0, 3).join(' ')}`);
    if (kind === 'type') fail('custom types are unsupported');
    // Reject escape hatches, implicit objects and embedded queries rather than
    // guessing the semantics of arbitrary PostgreSQL SQL.
    for (const token of statement)
      if (
        [
          'cascade',
          'select',
          'as',
          'inherits',
          'partition',
          'attach',
          'detach',
          'owner',
          'authorization',
          'execute',
          'function',
          'procedure',
          'tablespace',
        ].includes(token)
      )
        fail(`unsupported SQL clause: ${token}`);
    if (kind === 'schema') {
      if (
        verb !== 'create' ||
        identifier(statement[skipExists(2)]) !== manifest.id ||
        statement.length !== skipExists(2) + 1
      )
        fail('only CREATE SCHEMA for the owned schema is allowed');
      continue;
    }
    let at = 2;
    if (kind === 'unique') {
      if (verb !== 'create' || statement[2] !== 'index')
        fail('expected CREATE UNIQUE INDEX');
      at++;
    }
    if (statement[at] === 'concurrently') at++;
    at = skipExists(at);
    // PostgreSQL places an unqualified index in the owning table's schema.
    // Ownership is established by the mandatory schema-qualified ON target below.
    if (
      verb === 'create' &&
      (kind === 'index' || kind === 'unique') &&
      statement[at + 1] !== '.'
    ) {
      if (!identifier(statement[at])) fail('index requires an identifier');
      at++;
    } else at = qualified(at);
    if (verb === 'create' && (kind === 'index' || kind === 'unique')) {
      if (statement[at] !== 'on') fail('index requires ON schema.table');
      qualified(at + 1);
    }
    if (verb === 'drop' && statement.length !== at)
      fail('DROP accepts one qualified object without CASCADE');
    if (
      verb === 'alter' &&
      (statement[at] === 'rename' ||
        statement.some(
          (token, index) =>
            token === 'schema' && statement[index - 1] === 'set',
        ))
    )
      fail('moving or renaming owned objects is unsupported');
    for (let index = at; index < statement.length; index++) {
      if (statement[index] === 'references') qualified(index + 1, true);
      if (statement[index] === 'like') qualified(index + 1);
    }
    if (kind === 'table' && verb !== 'drop') {
      const checkColumn = (start: number) => {
        if (!identifier(statement[start])) fail('expected column name');
        columnType(start + 1);
      };
      if (verb === 'create') {
        if (statement[at] !== '(')
          fail('CREATE TABLE requires explicit columns');
        let depth = 0;
        for (let index = at + 1; index < statement.length; index++) {
          if (
            index === at + 1 ||
            (statement[index - 1] === ',' && depth === 0)
          ) {
            if (statement[index] === 'like')
              fail('copied column types are unsupported');
            if (!tableConstraint(index)) checkColumn(index);
          }
          if (statement[index] === '(') depth++;
          if (statement[index] === ')') depth--;
        }
      } else {
        let depth = 0;
        for (let index = at; index < statement.length; index++) {
          if (index === at || (statement[index - 1] === ',' && depth === 0)) {
            let cursor = index + 1;
            if (statement[index] === 'add') {
              if (statement[cursor] === 'column') cursor++;
              cursor = skipExists(cursor);
              if (!tableConstraint(cursor)) checkColumn(cursor);
            } else if (statement[index] === 'alter') {
              if (statement[cursor] === 'column') cursor++;
              cursor++; // column name
              if (
                statement[cursor] === 'set' &&
                statement[cursor + 1] === 'data'
              )
                cursor += 2;
              if (statement[cursor] === 'type') columnType(cursor + 1);
            }
          }
          if (statement[index] === '(') depth++;
          if (statement[index] === ')') depth--;
        }
      }
    }
    // DDL expressions run with the migration owner's privileges. Checking the
    // target table alone cannot contain calls such as nextval, including calls
    // buried in CHECKs, index expressions or ALTER ... USING. Only grammatical
    // column lists, constraints and numeric type modifiers may look like calls.
    for (let index = at; index < statement.length; index++) {
      const token = statement[index];
      if (token === ':') fail('casts in DDL expressions are unsupported');
      if (
        token?.startsWith("'") &&
        identifier(statement[index - 1]) &&
        statement[index - 1] !== 'default'
      )
        fail('typed literals in DDL expressions are unsupported');
      if (token === 'default') {
        let end = index + 1;
        let depth = 0;
        while (statement[end] === '(') {
          structuralParens.add(end);
          depth++;
          end++;
        }
        if (['+', '-'].includes(statement[end] ?? '')) end++;
        const literal = statement[end++];
        if (
          !literal ||
          !/^(?:'(?:''|[^'])*'|[0-9]+|true|false|null)$/.test(literal)
        )
          fail('DEFAULT accepts only literal values');
        while (depth > 0 && statement[end] === ')') {
          depth--;
          end++;
        }
        if (
          depth !== 0 ||
          (end < statement.length &&
            ![
              ',',
              ')',
              'not',
              'null',
              'primary',
              'unique',
              'references',
              'check',
              'constraint',
            ].includes(statement[end] ?? ''))
        )
          fail('DEFAULT accepts only literal values');
      }
      if (token !== '(' || structuralParens.has(index)) continue;
      const previous = statement[index - 1];
      if (!identifier(previous)) continue;
      if (
        ['check', 'unique'].includes(previous ?? '') ||
        (previous === 'key' &&
          ['primary', 'foreign'].includes(statement[index - 2] ?? ''))
      )
        continue;
      if (
        [
          'numeric',
          'decimal',
          'varchar',
          'char',
          'timestamp',
          'time',
          'interval',
          'bit',
        ].includes(previous ?? '') &&
        statement[index - 2] !== '.' &&
        /^[0-9]+(?: , [0-9]+)?$/.test(
          statement.slice(index + 1, statement.indexOf(')', index)).join(' '),
        )
      )
        continue;
      fail(`executable expression is unsupported: ${previous ?? '<missing>'}`);
    }
  }
}

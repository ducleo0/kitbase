import type { ModuleManifest } from '../../sdk/src/module.js';

/** A deliberately closed SQL subset: unsupported syntax must be reviewed first.
 * Strings/comments are tokens, never searched as SQL. Dynamic SQL, functions,
 * DML, search_path changes, table moves and cascading drops are not accepted.
 */
export function validateModuleMigration(
  manifest: Pick<ModuleManifest, 'id' | 'dependsOn'>,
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
    tokens.push(token.startsWith('"') ? token : token.toLowerCase());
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
          ((owner === 'identity' && object === 'workspace') ||
            Object.hasOwn(manifest.dependsOn, owner))
        )
      )
        fail(
          `${reference ? 'undeclared dependency' : 'outside owned schema'}: ${label}`,
        );
      return at + 3;
    };
    const skipExists = (at: number) =>
      statement[at] === 'if' ? at + (statement[at + 1] === 'not' ? 3 : 2) : at;
    const [verb, kind] = statement;
    // The sole executable call is the existing C03-S02 registration API.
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
    if (
      !['create', 'alter', 'drop'].includes(verb ?? '') ||
      !['schema', 'table', 'index', 'unique', 'sequence', 'type'].includes(
        kind ?? '',
      )
    )
      fail(`unsupported statement: ${statement.slice(0, 3).join(' ')}`);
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
    at = qualified(skipExists(at));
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
  }
}

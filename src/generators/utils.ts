import { Schema, Type } from './ast.js';

export const sanitizeKey = (value: any) =>
  value
    .toString()
    .trim()
    .toUpperCase()
    .replace(/[^a-zA-Z0-9_]+|^_+|_+$/g, '_')
    .replace(/_+/g, '_');

export const sanitizeEnumKey = (value: string) =>
  value
    .toString()
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_') // Replace non-alphanumeric characters with '_'
    .replace(/_+/g, '_') // Merge consecutive underscores
    .replace(/(^_+)|(_+$)/g, '') // Remove leading/trailing underscores
    .split('_') // Split by underscores
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()) // Capitalize each word
    .join(''); // Join words into PascalCase

const enumTypeMapping: Record<Type, string> = {
  [Type.ANY]: 'Any',
  [Type.STRING]: 'String',
  [Type.BOOLEAN]: 'Boolean',
  [Type.INTEGER]: 'Integer',
  [Type.NUMBER]: 'Number',
  [Type.OBJECT]: 'Object',
  [Type.ARRAY]: 'Array',
  [Type.UNION]: 'Union',
};

export const getEnumPropertyTypes = (schema: Schema): string => {
  let enumTypes;
  if ('types' in schema) {
    enumTypes = schema.types.map((p) => enumTypeMapping[p.type]).join('_');
  } else {
    enumTypes = enumTypeMapping[schema.type];
  }

  return enumTypes;
};

// escapeStringLiteral makes tracking-plan text safe inside a generated string
// literal delimited by `quote`. Doubling the backslash first also disarms Java
// unicode escapes (\u0022) and Swift interpolation (\(...)).
export const escapeStringLiteral = (value: string, quote: string): string =>
  value
    .replace(/\\/g, '\\\\')
    .split(quote)
    .join('\\' + quote)
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r');

// toNumericLiteral returns a numeric literal for an enum value, or undefined
// when the value is not a finite number. Anything else would be written into
// the generated source as raw code.
export const toNumericLiteral = (value: unknown): string | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? `${value}` : undefined;

// checkStructure throws when generated C-family source has an unterminated
// comment or string, or unbalanced brackets. It is the parse check for
// generators that have no formatter.
// ponytail: lexical check only, well-formed injected code passes it. Escaping
// (commentSafe, escapeStringLiteral) is the defence. Use a real parser per
// language if malformed output still ships.
export const checkStructure = (path: string, source: string): void => {
  const closers: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const stack: string[] = [];
  const fail = (what: string): never => {
    throw new Error(`Generated file ${path} is malformed: ${what}`);
  };

  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      const end = source.indexOf('\n', i);
      i = end === -1 ? source.length : end;
    } else if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      if (end === -1) fail('unterminated comment');
      i = end + 1;
    } else if (c === '"' || c === "'") {
      for (i++; source[i] !== c; i++) {
        if (source[i] === '\\') i++;
        if (i >= source.length || source[i] === '\n') fail('unterminated string');
      }
    } else if (closers[c]) {
      stack.push(closers[c]);
    } else if (c === ')' || c === ']' || c === '}') {
      if (stack.pop() !== c) fail(`unbalanced "${c}"`);
    }
  }
  if (stack.length > 0) fail(`missing "${stack.pop()}"`);
};

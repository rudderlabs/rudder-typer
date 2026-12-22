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
// literal. `quotes` holds each quote character to escape. Doubling the
// backslash first also disarms Java unicode escapes (\u0022) and Swift
// interpolation (\(...)).
// ponytail: control characters other than tab and line breaks are removed,
// because each language spells their escape differently and Swift refuses
// them raw. Escape them per language if a plan needs one in a value.
export const escapeStringLiteral = (value: string, quotes: string): string =>
  [...quotes]
    .reduce((text, quote) => text.split(quote).join('\\' + quote), value.replace(/\\/g, '\\\\'))
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/[\x00-\x1f\x7f]/g, '');

// toNumericLiteral returns a numeric literal for an enum value, or undefined
// when the value is not a finite number. A numeric string such as "1" counts,
// as it did before. The result is always printed from a number, so no text
// from the tracking plan reaches the generated source.
export const toNumericLiteral = (value: unknown): string | undefined => {
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof number === 'number' && Number.isFinite(number) ? `${number}` : undefined;
};

// isInt64 reports whether a value fits a 64-bit integer literal (Java long,
// Swift Int). Integers in that range print as plain digits.
export const isInt64 = (value: unknown): boolean =>
  Number.isInteger(value) && (value as number) >= -(2 ** 63) && (value as number) < 2 ** 63;

// checkStructure throws when generated C-family source has an unterminated
// comment or string, or unbalanced brackets. It is the parse check for
// generators that have no formatter. It returns the source with comments and
// string contents removed, which the generator check uses.
// ponytail: lexical check only, well-formed injected code passes it. Escaping
// (commentSafe, escapeStringLiteral) is the defence. Use a real parser per
// language if malformed output still ships.
export const checkStructure = (path: string, source: string): string => {
  const closers: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const stack: string[] = [];
  // Swift block comments nest. Java and Objective-C comments end at the first "*/".
  const nested = path.endsWith('.swift');
  let code = '';
  const fail = (what: string): never => {
    throw new Error(`Generated file ${path} is malformed: ${what}`);
  };

  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    const next = source[i + 1];
    if (c === '/' && next === '/') {
      const end = source.indexOf('\n', i);
      // A backslash at the end joins the next line to the comment in C and Objective-C.
      if (/\\\s*$/.test(source.slice(i, end === -1 ? undefined : end))) {
        fail('line comment ends in a backslash');
      }
      i = end === -1 ? source.length : end - 1;
    } else if (c === '/' && next === '*') {
      let depth = 1;
      for (i += 2; depth > 0; i++) {
        if (i >= source.length) fail('unterminated comment');
        if (source[i] === '*' && source[i + 1] === '/') {
          depth--;
          i++;
        } else if (nested && source[i] === '/' && source[i + 1] === '*') {
          depth++;
          i++;
        }
      }
      i--;
    } else if (c === '"' || c === "'") {
      for (i++; source[i] !== c; i++) {
        if (source[i] === '\\') i++;
        if (i >= source.length || source[i] === '\n') fail('unterminated string');
        if (source.charCodeAt(i) < 0x20) fail('control character in a string');
      }
      code += c + c;
    } else {
      if (closers[c]) stack.push(closers[c]);
      else if ((c === ')' || c === ']' || c === '}') && stack.pop() !== c)
        fail(`unbalanced "${c}"`);
      code += c;
    }
  }
  if (stack.length > 0) fail(`missing "${stack.pop()}"`);
  return code;
};

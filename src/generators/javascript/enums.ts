import { escapeStringLiteral, sanitizeKey, toNumericLiteral } from '../utils.js';

// Builds the body of an `enum X { ... }` declaration, e.g.
// "S_FOO = 'foo',\n    S_BAR = 'bar',".
// Booleans/nulls are dropped because TS string/number enums only accept those
// two literal types.
// Returns undefined when no value is left. The caller then uses the plain type.
export const convertToEnum = (values: any[], type: string): string | undefined => {
  const unionTypes = [...new Set(type.split(' | '))];

  const members = values
    .filter((value) => value !== null && value !== undefined)
    .map((value) => {
      let key, formattedValue;

      if (type === 'number' || (unionTypes.includes('number') && typeof value === 'number')) {
        key = 'N_' + sanitizeKey(value);
        formattedValue = toNumericLiteral(value);
      } else if (
        type === 'string' ||
        (unionTypes.includes('string') && typeof value === 'string')
      ) {
        key = 'S_' + sanitizeKey(value);
        formattedValue = `'${escapeStringLiteral(value.toString().trim(), "'")}'`;
      }

      return key && formattedValue ? `${key} = ${formattedValue}` : null;
    })
    .filter(Boolean);

  return members.length > 0 ? members.join(',\n    ') + ',' : undefined;
};

// Builds the body of a `type X = ...` declaration, e.g. "'foo' | 'bar'".
// Booleans/nulls are dropped to mirror convertToEnum behaviour; extending this
// to include them is straightforward (TS supports `true`/`false`/`null` literals)
// and can be done in a follow-up.
// Returns "never" when no values survive — produces a valid (uninhabited) type
// rather than empty output that would fail to compile.
export const convertToUnion = (values: any[], type: string): string => {
  const unionTypes = [...new Set(type.split(' | '))];

  const literals = values
    .map((value) => {
      if (type === 'number' || (unionTypes.includes('number') && typeof value === 'number')) {
        // null and booleans are valid literal types, and were written before.
        return value === null || typeof value === 'boolean'
          ? `${value}`
          : (toNumericLiteral(value) ?? null);
      }
      if (value === null || value === undefined) return null;
      if (type === 'string' || (unionTypes.includes('string') && typeof value === 'string')) {
        return `'${escapeStringLiteral(value.toString().trim(), "'")}'`;
      }
      return null;
    })
    .filter((v): v is string => v !== null);

  return literals.length > 0 ? literals.join(' | ') : 'never';
};

import { commentSafe, parse } from '../src/generators/ast';
import { checkStructure, escapeStringLiteral, toNumericLiteral } from '../src/generators/utils';
import { convertToEnum, convertToUnion } from '../src/generators/javascript/enums';

// RUD-3604: tracking-plan text must not be able to end a generated comment.
describe('commentSafe', () => {
  test.each([
    ['x */ static { evil(); } /*', 'x * / static { evil(); } / *'],
    ['*/*', '* / *'],
    ['\\u002a\\u002f static {} \\uu002f\\u002a', '\\ u002a\\ u002f static {} \\ uu002f\\ u002a'],
    ['line one\r\nevil(); more', 'line one evil(); more'],
    ['plain text, a/b and 2*3', 'plain text, a/b and 2*3'],
  ])('neutralizes %j', (input, expected) => {
    expect(commentSafe(input)).toBe(expected);
  });

  test('parse sanitizes event and property descriptions', () => {
    const schema = parse({
      type: 'object',
      description: 'a */ b',
      properties: { p: { type: 'string', description: 'c\n*/ d' } },
    });

    expect(JSON.stringify(schema)).not.toMatch(/\*\/|\\n/);
  });
});

// RUD-3604: enum values and names must not be able to end a generated string literal.
describe('string literals', () => {
  test.each([
    ['a"b', '"', 'a\\"b'],
    ['\\"); evil(); //', '"', '\\\\\\"); evil(); //'],
    ['\\u0022 \\(evil())', '"', '\\\\u0022 \\\\(evil())'],
    ['line\nbreak\r', '"', 'line\\nbreak\\r'],
    ["it's", "'", "it\\'s"],
  ])('escapes %j', (input, quote, expected) => {
    expect(escapeStringLiteral(input, quote)).toBe(expected);
  });

  test('numeric enum values must be finite numbers', () => {
    expect(toNumericLiteral(1.5)).toBe('1.5');
    expect(toNumericLiteral('1; evil()')).toBeUndefined();
    expect(toNumericLiteral(['1); evil()'])).toBeUndefined();
    expect(toNumericLiteral(NaN)).toBeUndefined();
  });

  test('JavaScript enums drop non-numeric values and escape strings', () => {
    expect(convertToEnum(['1; evil()', 2], 'number')).toBe('N_2 = 2,');
    expect(convertToUnion(['1; evil()', 2], 'number')).toBe('2');
    expect(convertToEnum(["\\'; evil(); //"], 'string')).toBe("S__EVIL_ = '\\\\\\'; evil(); //',");
  });
});

describe('checkStructure', () => {
  test('accepts balanced source with brackets inside comments and strings', () => {
    const source = 'class A { /* ) */ String s = "}\\""; char c = \'{\'; // (\n }';
    expect(() => checkStructure('A.java', source)).not.toThrow();
  });

  test.each([
    ['class A { /* open', 'unterminated comment'],
    ['class A { String s = "open\n; }', 'unterminated string'],
    ['class A { } }', 'unbalanced "}"'],
    ['class A { void f() {', 'missing "}"'],
  ])('rejects %j', (source, message) => {
    expect(() => checkStructure('A.java', source)).toThrow(message);
  });
});

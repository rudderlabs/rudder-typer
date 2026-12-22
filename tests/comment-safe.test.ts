import { commentSafe, extractRefName, parse } from '../src/generators/ast';
import {
  checkStructure,
  escapeStringLiteral,
  isInt64,
  toNumericLiteral,
} from '../src/generators/utils';
import { convertToEnum, convertToUnion } from '../src/generators/javascript/enums';

// RUD-3604: tracking-plan text must not be able to end a generated comment.
describe('commentSafe', () => {
  test.each([
    ['x */ static { evil(); } /*', 'x * / static { evil(); } / * '],
    ['*/*', ' * / * '],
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

describe('enum members', () => {
  test('escapeStringLiteral escapes every quote character it is given', () => {
    expect(escapeStringLiteral(`a"b'c\\`, `"'`)).toBe(`a\\"b\\'c\\\\`);
  });

  test('an enum with no usable value is undefined, and null is left out', () => {
    expect(convertToEnum([true, false], 'number')).toBeUndefined();
    expect(convertToEnum(['low', null], 'string')).toBe("S_LOW = 'low',");
    expect(convertToUnion(['low', null], 'string')).toBe("'low'");
  });

  test('a tab is escaped and other control characters are removed', () => {
    expect(escapeStringLiteral('a\tb\u0001c', '"')).toBe('a\\tbc');
  });

  test.each([
    ['folder C:\\temp\\', 'folder C:\\temp'],
    ['/ starts', ' / starts'],
    ['ends *', 'ends * '],
  ])('commentSafe(%j) is %j', (input, expected) => {
    expect(commentSafe(input)).toBe(expected);
  });

  test('a custom type reference holds only name characters', () => {
    expect(extractRefName('#/$defs/Money-1')).toBe('Money-1');
    expect(extractRefName("#/$defs/x']; evil(); //")).toBeNull();
  });

  test('a numeric string is a number enum value, as before', () => {
    expect(convertToEnum(['1', '2'], 'number')).toBe('N_1 = 1,\n    N_2 = 2,');
    expect(convertToUnion(['1', ' 2 ', ''], 'number')).toBe('1 | 2');
  });

  test('the union style keeps null and booleans for a number type', () => {
    expect(convertToUnion([1, null], 'number')).toBe('1 | null');
    expect(convertToUnion([true, 2], 'number')).toBe('true | 2');
  });

  test.each([
    [1, true],
    [1e18, true],
    [-5, true],
    [1.5, false],
    [1e21, false],
    [2 ** 63, false],
    [-(2 ** 63), true],
    ['1', false],
  ])('isInt64(%j) is %j', (value, expected) => {
    expect(isInt64(value)).toBe(expected);
  });
});

describe('checkStructure', () => {
  test('counts nested block comments in Swift only', () => {
    const source = "/** a /* it's :) */ b ( */ struct A { }";
    expect(() => checkStructure('A.swift', source)).not.toThrow();
    expect(() => checkStructure('A.java', source)).toThrow('is malformed');
  });

  test.each([
    ['// ends in a backslash \\\nint a;', 'line comment ends in a backslash'],
    ['String s = "a\tb";', 'control character in a string'],
  ])('rejects %j', (source, message) => {
    expect(() => checkStructure('A.m', source)).toThrow(message);
  });

  test('returns the code without comments and string contents', () => {
    expect(checkStructure('A.java', 'a /* x */ = "y"; // z\nb')).toBe('a  = ""; \nb');
  });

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

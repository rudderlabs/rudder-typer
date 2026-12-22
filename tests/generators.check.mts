// Generates every client from one tracking plan that puts awkward text in
// every field, and checks that each output is well formed and that none of
// the text became code. Run it with `npm test`. It is a standalone script
// because jest cannot load gen.ts (templates.ts uses import.meta).
import assert from 'node:assert/strict';
import ts from 'typescript';
import { gen } from '../src/generators/gen.ts';
import { checkStructure } from '../src/generators/utils.ts';

const CALL = 'evil.call(1)';
const text = `it's :) */ ${CALL}; /* \\u002a\\u002f ${CALL}; \\u002f\\u002a\r${CALL};\n${CALL}; \\(${CALL}) \${${CALL}}`;
const strings = [
  'ok',
  'first\tlast\u0001',
  null,
  ' Gold ',
  `\\"); ${CALL}; //`,
  `\\'; ${CALL}; //`,
  `\\u0022); ${CALL}; //`,
  `a\\(${CALL})b`,
];
const numbers: unknown[] = [1, 2, 1.5, 1e21, `3); ${CALL}; //`, [`4); ${CALL}; //`], true];

const event = (eventType: string, title: string, description = text) => ({
  title,
  description,
  type: 'object',
  eventType,
  properties: {
    properties: {
      type: 'object',
      description: text,
      $defs: {
        'Money-1': { type: 'number', description: text },
        [`x']; ${CALL}; //`]: { type: 'string', description: text },
      },
      required: ['email'],
      properties: {
        email: { type: 'string', description: "Customer's email", minLength: 3 },
        folder: { type: 'string', description: 'folder C:\\temp\\' },
        after: { type: 'string', description: `/ ${CALL}; a description that starts with a slash` },
        'tab\tname': { type: 'string', description: `ends with a star *` },
        money: { $ref: '#/$defs/Money-1' },
        badRef: { $ref: `#/$defs/x']; ${CALL}; //` },
        monies: { type: 'array', items: { $ref: `#/$defs/x'][]; ${CALL}; //` } },
        smiley: { type: 'string', description: 'Email :)', format: 'email' },
        pattern: { type: 'string', description: text, pattern: `^.*/ ${CALL}; /*\\u002a\\u002f$` },
        tier: { type: 'string', description: text, enum: strings },
        count: { type: 'integer', description: text, enum: numbers },
        ratio: { type: 'number', description: text, enum: numbers },
        [`q"); ${CALL}; // */ ${CALL}; /*`]: { type: 'string', description: text },
        nested: {
          type: 'object',
          description: text,
          properties: {
            inner: { type: 'integer', description: text },
            path: { type: 'string', description: 'folder C:\\temp\\' },
            after: { type: 'string', description: 'the property after it' },
          },
        },
      },
    },
  },
});

const plan = (
  calls = [
    event('track', 'Plain'),
    event('track', 'Slash', `/ ${CALL}; starts with a slash`),
    event('track', `Bad */ ${CALL}; /* \\"); ${CALL}; //`),
  ],
) => ({
  url: `u \`); ${CALL}; // \${${CALL}}`,
  id: `i"); ${CALL}; // '); ${CALL}; //`,
  version: `1}; ${CALL}; //`,
  name: `n */ ${CALL}; /*`,
  trackCalls: calls,
  screenCalls: [event('screen', 'Screen')],
  pageCalls: [event('page', 'Page')],
  identifyCalls: [event('identify', 'Identify')],
  groupCalls: [event('group', 'Group')],
});

const clients: Record<string, object> = {
  java: { sdk: 'analytics-android', language: 'java' },
  swift: { sdk: 'analytics-ios', language: 'swift' },
  'objective-c': { sdk: 'analytics-ios', language: 'objective-c' },
  typescript: { sdk: 'analytics-node', language: 'typescript' },
  'typescript-union': { sdk: 'analytics-node', language: 'typescript', enumStyle: 'union' },
  javascript: { sdk: 'analytics.js', language: 'javascript' },
};

const generate = (client: object, trackingPlan: object) =>
  gen(structuredClone(trackingPlan) as never, {
    client: client as never,
    rudderTyperVersion: 'test',
    isDevelopment: true,
  });

// codeOf returns a file's code with comments and string contents removed. It
// throws when the file is malformed.
const codeOf = (path: string, contents: string): string => {
  if (!/\.(ts|js)$/.test(path)) return checkStructure(path, contents);
  const file = ts.createSourceFile(path, contents, ts.ScriptTarget.Latest, true);
  const errors = (file as unknown as { parseDiagnostics: unknown[] }).parseDiagnostics;
  assert.equal(errors.length, 0, `${path} has syntax errors`);
  const identifiers: string[] = [];
  const walk = (node: ts.Node): void => {
    if (ts.isIdentifier(node)) identifiers.push(node.text);
    ts.forEachChild(node, walk);
  };
  walk(file);
  return identifiers.includes('evil') ? CALL : '';
};
const escaped = (code: string) => !/\bevil\s*\.\s*call\s*\(/.test(code);

// The check itself must see a breakout, or a pass below proves nothing.
assert.ok(!escaped(codeOf('X.java', `/** */ ${CALL}; /* */`)));
assert.ok(!escaped(codeOf('x.ts', `/** */ ${CALL}; /* */`)));

const outputs: Record<string, string> = {};
for (const [name, client] of Object.entries(clients)) {
  const files = await generate(client, plan());
  assert.ok(files.length > 0, `${name} generated no files`);
  for (const f of files) {
    assert.ok(escaped(codeOf(f.path, f.contents)), `${name}/${f.path}: plan text became code`);
  }
  outputs[name] = files.map((f) => f.contents).join('\n');
  console.log(`ok ${name}: ${files.length} files`);
}

// Integer enums: a fraction or a value past the 64-bit range is not a long or an Int.
assert.ok(!/1e\+21L|1\.5L/.test(outputs.java), 'java wrote a non-integer as a long');
assert.ok(!/case I_\w+ = (1\.5|1e\+21)/.test(outputs.swift), 'swift wrote a non-integer Int case');
// The union style keeps null.
const nullable = { ...event('track', 'Nullable') };
nullable.properties.properties.properties = { code: { type: 'number', enum: [1, null] } } as never;
const union = await generate(clients['typescript-union'], plan([nullable]));
assert.match(union[0].contents, /1 \| null/);

// A mixed type builds one enum from every type. Text is left out of a Swift Int enum.
const mixed = { ...event('track', 'Mixed') };
mixed.properties.properties.properties = {
  level: { type: ['string', 'number'], enum: ['low', 'high'] },
  count: { type: 'integer', enum: [1, 'bad'] },
} as never;
for (const [name, client] of Object.entries(clients)) {
  const files = await generate(client, plan([mixed]));
  const all = files.map((f) => f.contents).join('\n');
  if (name.startsWith('typescript')) assert.match(all, /S_LOW = 'low'|'low' \| 'high'/, name);
  if (name === 'swift') assert.ok(!all.includes('"bad"'), 'swift wrote text into an Int enum');
}

// A version that is not a number is never code. Outside JavaScript it stays text.
for (const [name, expected] of [
  ['typescript', /trackingPlanVersion: undefined/],
  ['java', /"trackingPlanVersion", "v2"/],
] as const) {
  const files = await generate(clients[name], { ...plan(), version: 'v2' });
  assert.match(files.map((f) => f.contents).join('\n'), expected, name);
}

// An enum with no usable value is not written, and the output is still well formed.
const empty = { ...event('track', 'Empty') };
empty.properties.properties.properties = {
  flag: { type: 'number', enum: [true, false] },
  either: { type: ['string', 'boolean'], enum: [true, false] },
  maybe: { type: ['string', 'null'], enum: ['low', null] },
} as never;
for (const [name, client] of Object.entries(clients)) {
  const files = await generate(client, plan([empty]));
  for (const f of files) codeOf(f.path, f.contents);
  // The union style still writes `true | false` for a number type, as before.
  if (name === 'typescript-union') continue;
  assert.ok(!/Flag_Number|flag_Number/.test(files.map((f) => f.contents).join('\n')), name);
}

// A custom type keeps its reference. A reference with other characters is not one.
assert.match(outputs.typescript, /CustomTypeDefs\['Money-1'\]/);

console.log('ok generators');

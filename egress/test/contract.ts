import { Ajv } from 'ajv';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const contract = parse(readFileSync(new URL('../openapi.yaml', import.meta.url), 'utf8'));
const ajv = new Ajv({ strict: false, validateFormats: false });

type Answer = { statusCode: number; body: string };

/** Fails unless openapi.yaml has this status for the operation, and the body fits its schema. */
export const assertInContract = (method: string, path: string, answer: Answer) => {
  const documented = contract.paths[path]?.[method]?.responses?.[answer.statusCode];
  assert.ok(documented, `${method} ${path} has no ${answer.statusCode} in openapi.yaml`);
  const schema = documented.content?.['application/json']?.schema;
  if (!schema) return assert.equal(answer.body, '');
  const validate = ajv.compile({ ...schema, components: contract.components });
  assert.ok(validate(JSON.parse(answer.body)), ajv.errorsText(validate.errors));
};

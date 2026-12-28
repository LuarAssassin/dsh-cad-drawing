export const ALLOWED_TOOL_SCHEMA_KEYWORDS = new Set<string>([
  "type",
  "oneOf",
  "properties",
  "required",
  "additionalProperties",
  "items",
  "enum",
  "const",
  "description",
  "title",
  "default",
  "examples",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateWhitelistSchema(
  schema: unknown,
  currentPath = "$",
): string[] {
  const violations: string[] = [];
  if (!isPlainObject(schema)) {
    violations.push(`${currentPath}: schema node must be a plain object`);
    return violations;
  }

  for (const key of Object.keys(schema)) {
    if (!ALLOWED_TOOL_SCHEMA_KEYWORDS.has(key)) {
      violations.push(
        `${currentPath}.${key}: disallowed JSON Schema keyword "${key}"`,
      );
    }
  }

  if (schema.properties !== undefined) {
    if (!isPlainObject(schema.properties)) {
      violations.push(`${currentPath}.properties: must be an object`);
    } else {
      for (const [propName, propSchema] of Object.entries(schema.properties)) {
        violations.push(
          ...validateWhitelistSchema(
            propSchema,
            `${currentPath}.properties.${propName}`,
          ),
        );
      }
    }
  }

  if (schema.items !== undefined) {
    violations.push(
      ...validateWhitelistSchema(schema.items, `${currentPath}.items`),
    );
  }

  if (schema.oneOf !== undefined) {
    if (!Array.isArray(schema.oneOf)) {
      violations.push(`${currentPath}.oneOf: must be an array`);
    } else {
      for (let i = 0; i < schema.oneOf.length; i++) {
        violations.push(
          ...validateWhitelistSchema(
            schema.oneOf[i],
            `${currentPath}.oneOf[${i}]`,
          ),
        );
      }
    }
  }

  if (
    schema.additionalProperties !== undefined &&
    typeof schema.additionalProperties !== "boolean"
  ) {
    violations.push(
      ...validateWhitelistSchema(
        schema.additionalProperties,
        `${currentPath}.additionalProperties`,
      ),
    );
  }

  return violations;
}

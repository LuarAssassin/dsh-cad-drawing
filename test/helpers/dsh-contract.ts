import type { Buffer } from "node:buffer";
import type {
  ContentBlock,
  DshToolDefinition,
  DshToolExecuteContext,
} from "../../src/shared/types.ts";
import { inflateRawSync } from "node:zlib";
import { crc32Buffer } from "../../src/host/exporters/zip-writer.ts";
import { findNonLosslessPath } from "../../src/shared/lossless-json.ts";
import { validateWhitelistSchema } from "../../src/shared/schema-whitelist.ts";

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateJsonAgainstSchema(
  schema: Record<string, unknown>,
  value: unknown,
  currentPath = "$",
): string[] {
  if (Array.isArray(schema.oneOf)) {
    const branches = schema.oneOf as Array<Record<string, unknown>>;
    const matched = branches.filter(
      (branch) =>
        validateJsonAgainstSchema(branch, value, currentPath).length === 0,
    );
    if (matched.length === 0) {
      return [`${currentPath}: did not match any oneOf branch`];
    }
    return [];
  }

  const errors: string[] = [];
  if ("const" in schema && value !== schema.const) {
    errors.push(
      `${currentPath}: expected const ${JSON.stringify(schema.const)}`,
    );
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    errors.push(
      `${currentPath}: value ${JSON.stringify(value)} not in enum ${JSON.stringify(schema.enum)}`,
    );
  }

  const expectedType = schema.type;
  if (typeof expectedType === "string") {
    switch (expectedType) {
      case "null":
        if (value !== null) errors.push(`${currentPath}: expected null`);
        return errors;
      case "boolean":
        if (typeof value !== "boolean") {
          errors.push(`${currentPath}: expected boolean, got ${typeof value}`);
        }
        return errors;
      case "string":
        if (typeof value !== "string") {
          errors.push(`${currentPath}: expected string, got ${typeof value}`);
        }
        return errors;
      case "number":
        if (typeof value !== "number" || !Number.isFinite(value)) {
          errors.push(`${currentPath}: expected finite number`);
        }
        return errors;
      case "integer":
        if (typeof value !== "number" || !Number.isInteger(value)) {
          errors.push(`${currentPath}: expected integer`);
        }
        return errors;
      case "array": {
        if (!Array.isArray(value)) {
          errors.push(`${currentPath}: expected array`);
          return errors;
        }
        if (isPlainRecord(schema.items)) {
          for (let i = 0; i < value.length; i += 1) {
            errors.push(
              ...validateJsonAgainstSchema(
                schema.items,
                value[i],
                `${currentPath}[${i}]`,
              ),
            );
          }
        }
        return errors;
      }
      case "object": {
        if (!isPlainRecord(value)) {
          errors.push(`${currentPath}: expected object`);
          return errors;
        }
        const required = Array.isArray(schema.required)
          ? (schema.required as string[])
          : [];
        for (const reqKey of required) {
          if (!(reqKey in value)) {
            errors.push(`${currentPath}: missing required key "${reqKey}"`);
          }
        }
        const props = isPlainRecord(schema.properties) ? schema.properties : {};
        for (const [k, v] of Object.entries(value)) {
          const propSchema = props[k];
          if (isPlainRecord(propSchema)) {
            errors.push(
              ...validateJsonAgainstSchema(
                propSchema,
                v,
                `${currentPath}.${k}`,
              ),
            );
          } else if (schema.additionalProperties === false) {
            errors.push(`${currentPath}: unexpected additional key "${k}"`);
          } else if (isPlainRecord(schema.additionalProperties)) {
            errors.push(
              ...validateJsonAgainstSchema(
                schema.additionalProperties,
                v,
                `${currentPath}.${k}`,
              ),
            );
          }
        }
        return errors;
      }
      default:
        errors.push(`${currentPath}: unknown schema type "${expectedType}"`);
    }
  }
  return errors;
}

export async function runToolThroughDshPipeline(
  tool: DshToolDefinition,
  args: Record<string, unknown>,
  exec?: DshToolExecuteContext,
): Promise<{
  value: unknown;
  rendered: ContentBlock[];
  meta: Record<string, unknown> | undefined;
}> {
  const paramSchemaErrors = validateWhitelistSchema(
    tool.parameters,
    `${tool.name}.parameters`,
  );
  if (paramSchemaErrors.length > 0) {
    throw new Error(paramSchemaErrors.join("; "));
  }
  const outputSchemaErrors = validateWhitelistSchema(
    tool.output.schema,
    `${tool.name}.output.schema`,
  );
  if (outputSchemaErrors.length > 0) {
    throw new Error(outputSchemaErrors.join("; "));
  }

  const value = await tool.execute(args, exec);
  const badValuePath = findNonLosslessPath(value);
  if (badValuePath) {
    throw new Error(
      `${tool.name}: value is not lossless JSON at ${badValuePath}`,
    );
  }

  const schemaErrors = validateJsonAgainstSchema(
    tool.output.schema,
    value,
    `${tool.name}.value`,
  );
  if (schemaErrors.length > 0) {
    throw new Error(
      `${tool.name}: output schema validation failed: ${schemaErrors.join("; ")}`,
    );
  }

  const rendered = tool.output.render(args, value);
  const badRenderPath = findNonLosslessPath(rendered);
  if (badRenderPath) {
    throw new Error(
      `${tool.name}: output.render returned non-lossless JSON at ${badRenderPath}`,
    );
  }
  if (!Array.isArray(rendered) || rendered.length === 0) {
    throw new Error(`${tool.name}: output.render returned empty blocks`);
  }

  let meta: Record<string, unknown> | undefined;
  if (tool.output.presentationMeta) {
    meta = tool.output.presentationMeta(args, value);
    const badMetaPath = findNonLosslessPath(meta);
    if (badMetaPath) {
      throw new Error(
        `${tool.name}: output.presentationMeta returned non-lossless JSON at ${badMetaPath}`,
      );
    }
  }

  return { value, rendered, meta };
}

export function unzipArchiveEntries(zipBuf: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let offset = 0;
  while (offset + 4 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = zipBuf.readUInt16LE(offset + 8);
    const expectedCrc = zipBuf.readUInt32LE(offset + 14);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const uncompSize = zipBuf.readUInt32LE(offset + 22);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = zipBuf
      .subarray(nameStart, nameStart + nameLen)
      .toString("utf8");
    const compSlice = zipBuf.subarray(dataStart, dataStart + compSize);
    const raw = method === 8 ? inflateRawSync(compSlice) : compSlice;
    if (raw.length !== uncompSize) {
      throw new Error(`ZIP size mismatch for ${name}`);
    }
    if (crc32Buffer(raw) !== expectedCrc) {
      throw new Error(`ZIP CRC32 mismatch for ${name}`);
    }
    files.set(name, raw.toString("utf8"));
    offset = dataStart + compSize;
  }
  return files;
}

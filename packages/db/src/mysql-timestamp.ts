import {
  OperationNodeTransformer,
  type KyselyPlugin,
  type PluginTransformQueryArgs,
  type PluginTransformResultArgs,
  type PrimitiveValueListNode,
  type QueryResult,
  type RootOperationNode,
  type UnknownRow,
  type ValueNode,
} from "kysely";

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;

export function toMysqlTimestamp(value: string): string | undefined {
  if (!ISO_TIMESTAMP.test(value)) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().replace("T", " ").replace("Z", "");
}

class MysqlTimestampTransformer extends OperationNodeTransformer {
  protected override transformValue(node: ValueNode): ValueNode {
    if (typeof node.value === "string") {
      const transformed = toMysqlTimestamp(node.value);
      if (transformed) return { ...node, value: transformed };
    }
    return super.transformValue(node);
  }

  protected override transformPrimitiveValueList(
    node: PrimitiveValueListNode,
  ): PrimitiveValueListNode {
    return {
      ...node,
      values: node.values.map((value) =>
        typeof value === "string"
          ? (toMysqlTimestamp(value) ?? value)
          : value,
      ),
    };
  }
}

export class MysqlTimestampPlugin implements KyselyPlugin {
  private readonly transformer = new MysqlTimestampTransformer();

  transformQuery(args: PluginTransformQueryArgs): RootOperationNode {
    return this.transformer.transformNode(args.node);
  }

  async transformResult(
    args: PluginTransformResultArgs,
  ): Promise<QueryResult<UnknownRow>> {
    if (Array.isArray(args.result.rows)) {
      for (const row of args.result.rows) {
        for (const [key, value] of Object.entries(row)) {
          if (value instanceof Date && !Number.isNaN(value.getTime())) {
            row[key] = value.toISOString();
          }
        }
      }
    }
    return args.result;
  }
}

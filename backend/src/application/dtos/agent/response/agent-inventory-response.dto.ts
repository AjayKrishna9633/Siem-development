import type { IInventoryResult } from '../../../types/use-case/agent-inventory.types.ts';

// The same shape with every Date as an ISO 8601 string, which is what JSON carries.
export type Jsonified<T> = T extends Date
  ? string
  : T extends (infer U)[]
    ? Jsonified<U>[]
    : T extends object
      ? { [K in keyof T]: Jsonified<T[K]> }
      : T;

const jsonify = (value: unknown): unknown => {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(jsonify);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, jsonify(field)]));
};

export type InventoryDto = Jsonified<IInventoryResult['data']>;

// The section's data only: the client already knows which section it asked for.
export const toInventoryDto = (result: IInventoryResult): InventoryDto =>
  jsonify(result.data) as InventoryDto;

// JSONの値の型・範囲・必須項目を検査し、不正な場合は項目名付きのエラーを出す。
export const readObject = (
  value: unknown,
  label: string,
  keys: readonly string[],
): Record<string, unknown> => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label}はオブジェクトで指定してください。`);
  }

  const object = value as Record<string, unknown>;
  const unknownKey = Object.keys(object).find((key) => !keys.includes(key));
  if (unknownKey !== undefined) {
    throw new Error(`${label}に未対応の項目があります：${unknownKey}`);
  }

  const missingKey = keys.find((key) => !Object.hasOwn(object, key));
  if (missingKey !== undefined) {
    throw new Error(`${label}に必要な項目がありません：${missingKey}`);
  }

  return object;
};

export const readText = (
  value: unknown,
  label: string,
  allowEmpty = false,
  maximum = 200,
): string => {
  if (typeof value !== "string") {
    throw new Error(`${label}は文字列で指定してください。`);
  }

  const text = value.trim();
  if ((!allowEmpty && text.length === 0) || text.includes("\0")) {
    throw new Error(`${label}に有効な文字列を指定してください。`);
  }
  if (text.length > maximum) {
    throw new Error(`${label}は${maximum}文字以内で指定してください。`);
  }

  return text;
};

export const readInteger = (
  value: unknown,
  label: string,
  minimum = 1,
  maximum = Number.MAX_SAFE_INTEGER,
): number => {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < minimum ||
    value > maximum
  ) {
    throw new Error(`${label}は${minimum}~${maximum}の整数で指定してください。`);
  }

  return value;
};

export const readBoolean = (value: unknown, label: string): boolean => {
  if (typeof value !== "boolean") {
    throw new Error(`${label}はtrueまたはfalseで指定してください。`);
  }

  return value;
};

export const readArray = (
  value: unknown,
  label: string,
  maximum = 10000,
): unknown[] => {
  if (!Array.isArray(value)) {
    throw new Error(`${label}は配列で指定してください。`);
  }
  if (value.length > maximum) {
    throw new Error(`${label}は${maximum}件以内で指定してください。`);
  }

  return value;
};
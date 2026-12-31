/** All callers join the immutable original voucher as opening_source. */
export const openingPurposeSql =
  "coalesce(opening_source.payload->>'purpose',v.payload->>'purpose','normal')='opening'";
export const periodMovementSql = `NOT (${openingPurposeSql})`;

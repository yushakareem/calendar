export interface YearRange {
  firstYear: number;
  lastYear: number;
}

/** The years the calendar covers. This is the only place to change them. */
export const YEAR_RANGE: YearRange = { firstYear: 2027, lastYear: 2028 };

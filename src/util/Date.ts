// Date (day, month, year) — a faithful subset of the reference's Date class
// (endless-sky/source/Date.h): display strings only; the date is stored as a
// day counter internally so arithmetic is exact for whole days.
//
// Format strings match the reference's DMY convention (default):
// "Sat, 16 Nov 3013" and long-form "the 16th of November".

const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export class Date {
  day = 0;
  month = 0;
  year = 0;

  constructor(day = 0, month = 0, year = 0) {
    this.day = day;
    this.month = month;
    this.year = year;
  }

  // Whether this date is initialized (any of the three fields is set).
  valid(): boolean {
    return this.day !== 0 || this.month !== 0 || this.year !== 0;
  }

  // "Sat, 16 Nov 3013"
  toString(): string {
    if (!this.valid()) return '';
    const month = MONTHS[this.month - 1] ?? `?${this.month}`;
    return `${this.weekday()}, ${this.day} ${month} ${this.year}`;
  }

  private weekday(): string {
    const DAYS = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    return DAYS[this.weekdayNumber()];
  }

  // The reference's Date::WeekdayNumberOffset (Date.cpp:346-359): Zeller's
  // congruence, Saturday = 0 (the Weekday() table, :362).
  weekdayNumber(): number {
    let day = this.day;
    let month = this.month;
    let year = this.year;
    if (month < 3) {
      year -= 1;
      month += 12;
    }
    return (day + Math.floor((13 * (month + 1)) / 5) + year + Math.floor(year / 4) + 6 * Math.floor(year / 100) + Math.floor(year / 400)) % 7;
  }

  // The reference's Date::DaysSinceYearStart (Date.cpp:302-309): the day
  // count from January 1. NOTE the reference's SIMPLIFIED leap rule here —
  // `!(Year() % 4)` alone, no century exclusion (unlike the full Gregorian
  // count in daysSinceEpoch and the reference's own advance()) — a faithful
  // port keeps the quirk (the "day" / "month" / "year" conditions read it).
  daysSinceYearStart(): number {
    if (!this.valid()) return 0;
    const MDAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let result = this.day + MDAYS[this.month - 1];
    // Add 1 if this is a leap year and it is after February.
    if (this.month > 2 && !(this.year % 4)) ++result;
    return result;
  }

  // The reference's Date::DaysUntilYearEnd (Date.cpp:313-318) — the same
  // simplified leap rule.
  daysUntilYearEnd(): number {
    if (!this.valid()) return 0;
    return (this.year % 4 ? 365 : 366) - this.daysSinceYearStart();
  }

  // The reference's Date::DaysSinceEpoch — day number in the reference's
  // timeline (used for orbital angle).
  daysSinceEpoch(): number {
    if (!this.valid()) return 0;
    const MDAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let day = this.day;
    let month = this.month;
    let year = this.year;
    day += MDAYS[month - 1];
    // Leap day after February in leap years.
    if (month > 2 && !(year % 4) && ((year % 100) || !(year % 400))) ++day;
    --year;
    let days = day;
    days += 146097 * Math.floor(year / 400);
    year %= 400;
    days += 36524 * Math.floor(year / 100);
    year %= 100;
    days += 1461 * Math.floor(year / 4);
    year %= 4;
    days += 365 * year;
    return days;
  }

  // "the 16th of November"
  longString(): string {
    if (!this.valid()) return '';
    const month = MONTHS_LONG[this.month - 1] ?? `?${this.month}`;
    return `the ${this.day}${daySuffix(this.day)} of ${month}`;
  }

  // Advance (or rewind, for negative days) by whole days — a port of the
  // reference's Date::operator+ / operator++ (endless-sky/source/Date.cpp).
  // An uninitialized date does nothing, exactly like the reference.
  advance(days: number): void {
    if (!this.valid() || !days) return;
    let day = this.day;
    let month = this.month;
    let year = this.year;
    day += days;
    // The reference's leap-year count: !(year % 4) - !(year % 100) + !(year % 400).
    const isLeap = (y: number) => (y % 4 === 0 ? 1 : 0) - (y % 100 === 0 ? 1 : 0) + (y % 400 === 0 ? 1 : 0);
    const MDAYS = [31, 28 + isLeap(year), 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    while (day > MDAYS[month - 1]) {
      day -= MDAYS[month - 1];
      ++month;
      if (month == 13) {
        month = 1;
        ++year;
        // If we cycle to a new year, recalculate the days in February.
        MDAYS[1] = 28 + isLeap(year);
      }
    }
    while (day < 1) {
      --month;
      if (month == 0) {
        month = 12;
        --year;
        MDAYS[1] = 28 + isLeap(year);
      }
      day += MDAYS[month - 1];
    }
    this.day = day;
    this.month = month;
    this.year = year;
  }
}

function daySuffix(day: number): string {
  const lastTwo = day % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return 'th';
  switch (day % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}

/** The guest demo's events and categories. All invented. */
import type { Category } from './categories';
import type { EventRow } from './events';

export const sampleCategories: readonly Category[] = [
  { name: 'Home', color: 'dark green' },
  { name: 'Work', color: 'blue' },
  { name: 'Sport', color: 'dark orange' },
  { name: 'Holiday', color: 'maroon' },
  { name: 'Friends', color: 'purple' },
];

type Sample = [start: string, title: string, more?: EventRow];

const samples: Sample[] = [
  ['2027-01-01', 'Test: new year walk', { category: 'Sport' }],
  ['2027-01-12', 'Test: dentist appointment', { start_time: '14:20', duration: '1h 30m' }],
  ['2027-01-18', 'Test: ski trip', { end_date: '2027-01-22', category: 'Holiday' }],
  ['2027-01-20', 'Test: school play', { start_time: '18:00', duration: '2h', category: 'Friends' }],
  ['2027-02-06', 'Test: call a friend', { start_time: '11:00', category: 'Friends' }],
  ['2027-02-13', 'Test: late concert', { start_time: '22:30', duration: '3h', category: 'Friends' }],
  ['2027-03-08', 'Test: house painting', { end_date: '2027-03-19', category: 'Home' }],
  ['2027-03-10', 'Test: guests staying', { end_date: '2027-03-14', category: 'Friends' }],
  ['2027-03-11', 'Test: team lunch', { start_time: '12:00', duration: '1h', category: 'Work' }],
  ['2027-03-11', 'Test: library books due'],
  ['2027-03-11', 'Test: yoga class', { start_time: '18:30', duration: '45m', category: 'Sport' }],
  ['2027-04-29', 'Test: spring festival', { end_date: '2027-05-04', category: 'Holiday' }],
  ['2027-05-03', 'Test: car service', { start_time: '08:00', duration: '2 hrs', category: 'Home' }],
  ['2027-06-15', 'Test: birthday party', { start_time: '16:00', duration: '4h', category: 'Friends' }],
  ['2027-07-19', 'Test: summer holiday', { end_date: '2027-08-08', category: 'Holiday' }],
  ['2027-09-04', 'Test: cycling day', { start_time: '09:00', duration: '6h', category: 'Sport' }],
  ['2027-10-21', 'Test: parents evening', { start_time: '19:00', duration: '1 hr 30 mins' }],
  ['2027-12-24', 'Test: winter break', { end_date: '2028-01-03', category: 'Holiday' }],
  ['2027-12-31', 'Test: fireworks', { start_time: '23:00', duration: '2h', category: 'Friends' }],
  ['2028-02-29', 'Test: leap day picnic', { category: 'Home' }],
  ['2028-04-17', 'Test: conference', { end_date: '2028-04-20', category: 'Work' }],
  ['2028-04-18', 'Test: conference dinner', { start_time: '20:00', duration: '2h 30m', category: 'Work' }],
  ['2028-06-10', 'Test: garden party', { start_time: '15:00', category: 'Home' }],
  ['2028-07-24', 'Test: summer holiday', { end_date: '2028-08-11', category: 'Holiday' }],
  ['2028-09-12', 'Test: dentist appointment', { start_time: '09:40', duration: '40m' }],
  ['2028-11-11', 'Test: night train', { start_time: '21:15', duration: '10h' }],
];

export const sampleRows: readonly EventRow[] = samples.map(([start_date, title, more], index) => ({
  ...more,
  id: `sample-${index + 1}`,
  start_date,
  title,
}));

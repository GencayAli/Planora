/** Compatibility export: Calendar and Notes use the same feature-data connection. */
export {
  FEATURE_DATABASE_NAME as CALENDAR_DATABASE_NAME,
  createFeatureDatabaseCoordinator as createCalendarDatabaseCoordinator,
  featureDatabase as calendarDatabase,
} from '../../../storage/feature-database';

export type CoursePlannerApi = {
  readonly isDesktop: true;
  readonly getPlatform: () => Promise<string>;
}
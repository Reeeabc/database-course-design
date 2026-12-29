export const screenPaths = {
  overview: "/",
  projects: "/projects",
  departments: "/departments",
  researchers: "/researchers",
  accounts: "/accounts",
} as const;
export type Screen = keyof typeof screenPaths;
export const screenRoutes = (Object.keys(screenPaths) as Screen[]).map((screen) => ({
  path: screenPaths[screen],
  screen,
}));

// The profiles the tests' apps run in (e2e/launch.ts): each is deleted once its app has closed and
// every test that ran while it was open has ended as expected. Those of failed runs are kept, with
// their library, logs\gone.log and any crash dump, to see what happened.

/** What a profile needs to know of a test (Playwright's TestInfo). */
export interface TestLike {
  status?: string
  expectedStatus: string
}

export interface Profile {
  dir: string
  /** made by launchApp, not given to it: only those are deleted */
  ours: boolean
  open: boolean
  /** the tests that ran while its app was open */
  tests: Set<TestLike>
}

/**
 * The profiles to delete now, while `running` is the test under way (whose outcome isn't known
 * yet). The others are left: open, of a test under way, or of a run that failed.
 */
export function profilesToDelete(profiles: Profile[], running: TestLike | undefined): Profile[] {
  return profiles.filter(
    (p) => p.ours && !p.open && !(running && p.tests.has(running)) && [...p.tests].every((t) => t.status === t.expectedStatus)
  )
}

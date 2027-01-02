/**
 * The work this test file's process has done since `before` (process.cpuUsage()), in ms of the
 * processor. Not the time that has gone by: on a busy PC a test waits for its turn, and on GitHub's
 * machines, where several files run at once, it waited longer than it worked.
 */
export function workSince(before: NodeJS.CpuUsage): number {
  const { user, system } = process.cpuUsage(before)
  return (user + system) / 1000
}

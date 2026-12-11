/**
 * The longest a spec waits for real work to show: a spawned child, a request, a turn of the loop. The wait only ends a hang, so it is sized
 * for a loaded machine and a Windows runner, which take several times what an idle Linux machine does.
 */
export const WAIT_MS = 10000

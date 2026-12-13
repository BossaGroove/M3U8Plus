import path from 'node:path'
import { app } from 'electron'
import { settings } from '../settings'

/**
 * Folder a task downloads into: <save folder>/<task name>.
 * The UI refuses to start a task without a save folder; the fallback below is
 * kept from the original app.
 */
export function taskDir(safeName: string): string {
  const saveDir = settings.get('SaveVideoDir')
  // TODO(bug D25): tasks with the same name share (and overwrite) one folder.
  if (saveDir) return path.join(saveDir, safeName)
  // TODO(bug D22): this fallback is inside the app (bundle) when packaged.
  return path.join(app.getAppPath().replace(/resources\\app\.asar$/g, ''), 'download', safeName)
}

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
  if (saveDir) return path.join(saveDir, safeName)
  return path.join(app.getAppPath().replace(/resources\\app\.asar$/g, ''), 'download', safeName)
}

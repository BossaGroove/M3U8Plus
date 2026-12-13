import path from 'node:path'
import { app } from 'electron'
import winston from 'winston'

export const logDir = path.join(app.getPath('userData'), 'logs')

export const logger = winston.createLogger({
  level: 'debug',
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.printf(
      (info) =>
        `${String(info.timestamp)} ${info.level}: ${String(info.message)}` +
        (info.splat !== undefined ? String(info.splat) : ' ')
    )
  ),
  // TODO(bug D29): no size limit or rotation for the log files; debug level in packaged builds.
  transports: [
    new winston.transports.Console(),
    new winston.transports.File({ filename: path.join(logDir, 'error.log'), level: 'error' }),
    new winston.transports.File({ filename: path.join(logDir, 'all.log') })
  ]
})
